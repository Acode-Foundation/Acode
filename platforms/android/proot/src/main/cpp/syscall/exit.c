/* -*- c-set-style: "K&R"; c-basic-offset: 8 -*-
 *
 * This file is part of PRoot.
 *
 * Copyright (C) 2015 STMicroelectronics
 *
 * This program is free software; you can redistribute it and/or
 * modify it under the terms of the GNU General Public License as
 * published by the Free Software Foundation; either version 2 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful, but
 * WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
 * General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program; if not, write to the Free Software
 * Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA
 * 02110-1301 USA.
 */

#include <errno.h>       /* errno(3), E* */
#include <stdio.h>       /* sscanf(3), */
#include <sys/utsname.h> /* struct utsname, */
#include <linux/net.h>   /* SYS_*, */
#include <linux/ioctl.h> /* _IOW, */
#include <linux/prctl.h> /* PR_GET_AUXV, */
#include <string.h>      /* strlen(3), */
#include <unistd.h>      /* readlink(2), */
#include <sys/stat.h>    /* lstat(2), S_ISDIR, */
#ifdef __ANDROID__
#include <stdbool.h>     /* bool, true, false */
#include <stdint.h>      /* uint64_t, UINT64_MAX */
#include <sys/mman.h>    /* PROT_READ, PROT_EXEC, PROT_GROWS*, */
#endif

#include "cli/note.h"
#include "syscall/syscall.h"
#include "syscall/sysnum.h"
#include "syscall/socket.h"
#include "syscall/chain.h"
#include "syscall/heap.h"
#include "syscall/rlimit.h"
#include "syscall/netlink_fds.h"
#include "syscall/pipe_shadow.h"
#include "execve/execve.h"
#include "tracee/tracee.h"
#include "tracee/reg.h"
#include "tracee/mem.h"
#include "tracee/abi.h"
#include "tracee/seccomp.h"
#include "tracee/statx.h"
#include "path/path.h"
#include "ptrace/ptrace.h"
#include "ptrace/wait.h"
#include "extension/extension.h"
#include "arch.h"

#ifdef __ANDROID__
/**
 * Work around false Android SELinux execstack denials (-EACCES) when a
 * freshly mapped anonymous page is merged into an adjacent stack VMA.
 *
 * A musl pthread_create() stack can lack a bottom guard page, so a
 * subsequent mmap(..., PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS)
 * placed right below it merges into the stack VMA via vma_merge().  A
 * later mprotect(addr, len, ...|PROT_EXEC), such as OpenJDK's
 * check_pax(), then runs selinux_file_mprotect() before the VMA is
 * split; Linux sees the current stack pointer (or "[stack]") inside the
 * merged VMA and checks PROCESS__EXECSTACK (neverallowed on Android)
 * instead of PROCESS__EXECMEM.
 *
 * When a strict subrange of such an anonymous private rw-p VMA not
 * containing SP fails with -EACCES, split it into its own standalone
 * VMA with PROT_READ (preserving all page contents) and replay the
 * original mprotect().
 */
static void handle_mprotect_exit(Tracee *tracee)
{
	static uint64_t page_size = 0;
	word_t addr;
	word_t len_arg;
	word_t prot;
	uint64_t start;
	uint64_t len;
	uint64_t aligned_len;
	uint64_t end;
	uint64_t sp;
	char maps_path[64];
	char line[512];
	FILE *fp;
	bool should_split = false;

	if (tracee->chain.syscalls != NULL)
		return;

	if ((int) peek_reg(tracee, CURRENT, SYSARG_RESULT) != -EACCES)
		return;

	addr = peek_reg(tracee, ORIGINAL, SYSARG_1);
	len_arg = peek_reg(tracee, ORIGINAL, SYSARG_2);
	prot = peek_reg(tracee, ORIGINAL, SYSARG_3);

	if ((prot & PROT_EXEC) == 0 || len_arg == 0)
		return;

#ifdef PROT_GROWSDOWN
	if ((prot & PROT_GROWSDOWN) != 0)
		return;
#endif
#ifdef PROT_GROWSUP
	if ((prot & PROT_GROWSUP) != 0)
		return;
#endif

	if (page_size == 0) {
		long ps = sysconf(_SC_PAGESIZE);
		if (ps <= 0 || ((uint64_t) ps & ((uint64_t) ps - 1)) != 0)
			page_size = 4096;
		else
			page_size = (uint64_t) ps;
	}

	start = (uint64_t) addr;
	len = (uint64_t) len_arg;
	if ((start & (page_size - 1)) != 0)
		return;
	if (len > UINT64_MAX - (page_size - 1))
		return;
	aligned_len = (len + (page_size - 1)) & ~(page_size - 1);
	if (aligned_len == 0 || start > UINT64_MAX - aligned_len)
		return;
	end = start + aligned_len;

	sp = (uint64_t) peek_reg(tracee, ORIGINAL, STACK_POINTER);
	if (sp >= start && sp < end)
		return;

	snprintf(maps_path, sizeof(maps_path), "/proc/%d/maps", (int) tracee->pid);
	fp = fopen(maps_path, "r");
	if (fp == NULL)
		return;

	while (fgets(line, sizeof(line), fp) != NULL) {
		size_t line_len = strlen(line);
		unsigned long long vma_lo, vma_hi, inode;
		unsigned int dev_maj, dev_min;
		char perms[5];
		int pos = 0;

		if (line_len > 0 && line[line_len - 1] != '\n' && !feof(fp)) {
			int ch;
			while ((ch = fgetc(fp)) != EOF && ch != '\n')
				;
		}

		if (sscanf(line, "%llx-%llx %4s %*llx %x:%x %llu%n",
			   &vma_lo, &vma_hi, perms,
			   &dev_maj, &dev_min, &inode, &pos) != 6)
			continue;

		if ((uint64_t) vma_lo > start)
			break;
		if (start >= (uint64_t) vma_hi)
			continue;

		{
			const char *name = line + pos;
			size_t name_len;
			bool is_main_stack;
			bool is_thread_stack;
			bool contains_sp;

			while (*name == ' ' || *name == '\t')
				name++;
			name_len = strlen(name);
			while (name_len > 0) {
				char c = name[name_len - 1];
				if (c == '\n' || c == '\r' || c == ' ' || c == '\t')
					name_len--;
				else
					break;
			}

			is_main_stack = (name_len == 7 && memcmp(name, "[stack]", 7) == 0);
			is_thread_stack = (name_len > 8 && memcmp(name, "[stack:", 7) == 0 && name[name_len - 1] == ']');
			contains_sp = (sp >= (uint64_t) vma_lo && sp < (uint64_t) vma_hi);

			if (   end <= (uint64_t) vma_hi
			    && ((uint64_t) vma_lo < start || end < (uint64_t) vma_hi)
			    && strcmp(perms, "rw-p") == 0
			    && dev_maj == 0 && dev_min == 0 && inode == 0
			    && (name_len == 0 || is_main_stack || is_thread_stack)
			    && (contains_sp || is_main_stack))
				should_split = true;
		}
		break;
	}
	fclose(fp);

	if (!should_split)
		return;

	/* Split [start, end) into its own VMA without altering its bytes,
	 * then retry the tracee's original mprotect().  The restore call
	 * is reserved now, before the split removes PROT_WRITE, so the
	 * failure path never has to allocate while the page is read-only.  */
	if (register_chained_syscall(tracee, PR_mprotect,
				     addr, len_arg, PROT_READ, 0, 0, 0) < 0)
		return;
	if (restart_original_syscall(tracee) < 0) {
		TALLOC_FREE(tracee->chain.syscalls);
		return;
	}
	if (register_chained_syscall(tracee, PR_mprotect,
				     addr, len_arg, PROT_READ | PROT_WRITE, 0, 0, 0) < 0) {
		TALLOC_FREE(tracee->chain.syscalls);
		return;
	}
	tracee->chain.mprotect_split_state = MPROTECT_SPLIT_PENDING;
}
#endif /* __ANDROID__ */

/**
 * Translate the output arguments of the current @tracee's syscall in
 * the @tracee->pid process area. This function sets the result of
 * this syscall to @tracee->status if an error occured previously
 * during the translation, that is, if @tracee->status is less than 0.
 */
void translate_syscall_exit(Tracee *tracee)
{
	word_t syscall_number;
	word_t syscall_result;
	int status;

	status = notify_extensions(tracee, SYSCALL_EXIT_START, 0, 0);
	if (status < 0) {
		poke_reg(tracee, SYSARG_RESULT, (word_t) status);
		goto end;
	}
	if (status > 0)
		return;

	/* Set the tracee's errno if an error occured previously during
	 * the translation. */
	if (tracee->status < 0) {
		poke_reg(tracee, SYSARG_RESULT, (word_t) tracee->status);
		goto end;
	}

	/* If proot changed syscall to PR_void during enter,
	 * keep syscall result set during entry. */
	if (is_voided_syscall(tracee, MODIFIED))
		poke_reg(tracee, SYSARG_RESULT, peek_reg(tracee, MODIFIED, SYSARG_RESULT));

	/* Translate output arguments:
	 * - break: update the syscall result register with "status"
	 * - goto end: nothing else to do.
	 */
	syscall_number = get_sysnum(tracee, ORIGINAL);
	syscall_result = peek_reg(tracee, CURRENT, SYSARG_RESULT);
	switch (syscall_number) {
	case PR_brk:
		translate_brk_exit(tracee);
		goto end;

	case PR_getcwd: {
		char path[PATH_MAX];
		size_t new_size;
		size_t size;
		word_t output;

		size = (size_t) peek_reg(tracee, ORIGINAL, SYSARG_2);
		if (size == 0) {
			status = -EINVAL;
			break;
		}

		/* Ensure cwd still exists.  A mount may have covered it,
		 * the kernel keeps reporting its path then, as long as
		 * the directory itself exists.  */
		status = translate_path(tracee, path, AT_FDCWD, ".", false);
		if (status < 0 && tracee->fs->covered_cwd != NULL) {
			struct stat statl;

			if (   lstat(tracee->fs->covered_cwd, &statl) == 0
			    && S_ISDIR(statl.st_mode))
				status = 0;
		}
		if (status < 0)
			break;

		new_size = strlen(tracee->fs->cwd) + 1;
		if (size < new_size) {
			status = -ERANGE;
			break;
		}

		/* Overwrite the path.  */
		output = peek_reg(tracee, ORIGINAL, SYSARG_1);
		status = write_data(tracee, output, tracee->fs->cwd, new_size);
		if (status < 0)
			break;

		/* The value of "status" is used to update the returned value
		 * in translate_syscall_exit().  */
		status = new_size;
		break;
	}

	case PR_accept:
	case PR_accept4:
		/* Nothing special to do if no sockaddr was specified.  */
		if (peek_reg(tracee, ORIGINAL, SYSARG_2) == 0)
			goto end;
		/* Fall through.  */
	case PR_getsockname:
	case PR_getpeername: {
		word_t sock_addr;
		word_t size_addr;
		word_t max_size;

		/* Error reported by the kernel.  */
		if ((int) syscall_result < 0)
			goto end;

		sock_addr = peek_reg(tracee, ORIGINAL, SYSARG_2);
		size_addr = peek_reg(tracee, MODIFIED, SYSARG_3);
		max_size  = peek_reg(tracee, MODIFIED, SYSARG_6);

		status = translate_socketcall_exit(tracee, sock_addr, size_addr, max_size);
		if (status < 0)
			break;

		/* Don't overwrite the syscall result.  */
		goto end;
	}

	case PR_sendmmsg: {
		word_t vector = peek_reg(tracee, ORIGINAL, SYSARG_2);
		word_t copy   = peek_reg(tracee, MODIFIED, SYSARG_2);

		/* Nothing to report if nothing was sent, or if the kernel
		 * used the tracee's vector, see the enter stage.  */
		if ((int) syscall_result <= 0 || copy == vector)
			goto end;

		/* These messages were sent anyway: don't overwrite the
		 * syscall result.  */
		(void) translate_sendmmsg_exit(tracee, vector, copy, syscall_result);
		goto end;
	}

#define SYSARG_ADDR(n) (args_addr + ((n) - 1) * sizeof_word(tracee))

#define POKE_WORD(addr, value)			\
	poke_word(tracee, addr, value);		\
	if (errno != 0)	{			\
		status = -errno;		\
		break;				\
	}

#define PEEK_WORD(addr)				\
	peek_word(tracee, addr);		\
	if (errno != 0) {			\
		status = -errno;		\
		break;				\
	}

	case PR_socketcall: {
		word_t args_addr;
		word_t sock_addr;
		word_t size_addr;
		word_t max_size;
		word_t call;

		/* What PRoot answered itself, a fake netlink socket.  */
		if (is_voided_syscall(tracee, MODIFIED))
			goto end;

		args_addr = peek_reg(tracee, ORIGINAL, SYSARG_2);
		call = peek_reg(tracee, ORIGINAL, SYSARG_1);

		switch (call) {
		case SYS_SOCKET:
			/* See case PR_socket.  */
			record_netlink_socket(tracee, (int) syscall_result);
			goto end;

		case SYS_RECV:
		case SYS_RECVFROM:
		case SYS_RECVMSG: {
			/* See case PR_recvfrom.  The arguments of the
			 * caller are as they were.  */
			size_t nb_args = (call == SYS_RECVMSG ? 3 : call == SYS_RECV ? 4 : 6);
			word_t args[6];
			size_t i;

			for (i = 0; i < nb_args; i++) {
				args[i] = peek_word(tracee, SYSARG_ADDR(i + 1));
				if (errno != 0)
					goto end;
			}

			if (call == SYS_RECVMSG)
				handle_netlink_reply_exit(tracee, (int) args[0], true,
							  args[1], 0, (int) args[2]);
			else
				handle_netlink_reply_exit(tracee, (int) args[0], false,
							  args[1], args[2], (int) args[3]);

			if (call == SYS_RECVFROM)
				translate_recvfrom_exit(tracee, args[4], args[5], (int) syscall_result);
			else if (call == SYS_RECVMSG)
				translate_recvmsg_exit(tracee, args[1], (int) syscall_result);
			goto end;
		}

		case SYS_RECVMMSG: {
			/* See case PR_recvmmsg.  */
			word_t vector = peek_word(tracee, SYSARG_ADDR(2));

			if (errno == 0)
				translate_recvmmsg_exit(tracee, vector, (int) syscall_result);
			goto end;
		}

		case SYS_ACCEPT:
		case SYS_ACCEPT4:
			/* Nothing special to do if no sockaddr was specified.  */
			sock_addr = PEEK_WORD(SYSARG_ADDR(2));
			if (sock_addr == 0)
				goto end;
			/* Fall through.  */
		case SYS_GETSOCKNAME:
		case SYS_GETPEERNAME:
			/* Handle these cases below.  */
			status = 1;
			break;

		case SYS_BIND:
		case SYS_CONNECT:
			/* The substitute of a fake netlink socket was
			 * connected to PRoot instead, with arguments of
			 * its own.  */
			if (tracee->pending_netlink_connect) {
				word_t fd = peek_word(tracee, SYSARG_ADDR(1));

				finish_fake_netlink_connect(tracee, errno == 0 ? (int) fd : -1);
				goto end;
			}

			/* Restore the initial parameters: this memory was
			 * overwritten at the enter stage.  Remember: POKE_WORD
			 * puts -errno in status and breaks if an error
			 * occured.  */
			POKE_WORD(SYSARG_ADDR(2), peek_reg(tracee, MODIFIED, SYSARG_5));
			POKE_WORD(SYSARG_ADDR(3), peek_reg(tracee, MODIFIED, SYSARG_6));

			/* See case PR_bind.  */
			if (tracee->pending_bind != NULL) {
				status = finish_socket_bind(tracee, (int) syscall_result);
				poke_reg(tracee, SYSARG_RESULT, (word_t) status);
				goto end;
			}

			status = 0;
			break;

		case SYS_SENDMMSG: {
			word_t copy_args_addr = peek_reg(tracee, MODIFIED, SYSARG_2);
			word_t vector;
			word_t copy;

			/* See case PR_sendmmsg.  These messages were sent
			 * anyway: don't overwrite the syscall result.  */
			if ((int) syscall_result <= 0 || copy_args_addr == args_addr)
				goto end;

			vector = peek_word(tracee, SYSARG_ADDR(2));
			if (errno != 0)
				goto end;

			copy = peek_word(tracee, copy_args_addr + sizeof_word(tracee));
			if (errno != 0 || copy == vector)
				goto end;

			(void) translate_sendmmsg_exit(tracee, vector, copy, syscall_result);
			goto end;
		}

		default:
			status = 0;
			break;
		}

		/* Error reported by the kernel or there's nothing else to do.  */
		if ((int) syscall_result < 0 || status == 0)
			goto end;

		/* An error occured in SYS_BIND or SYS_CONNECT.  */
		if (status < 0)
			break;

		/* Remember: PEEK_WORD puts -errno in status and breaks if an
		 * error occured.  */
		sock_addr = PEEK_WORD(SYSARG_ADDR(2));
		size_addr = PEEK_WORD(SYSARG_ADDR(3));
		max_size  = peek_reg(tracee, MODIFIED, SYSARG_6);

		status = translate_socketcall_exit(tracee, sock_addr, size_addr, max_size);
		if (status < 0)
			break;

		/* Don't overwrite the syscall result.  */
		goto end;
	}

#undef SYSARG_ADDR
#undef PEEK_WORD
#undef POKE_WORD

	case PR_fchdir:
	case PR_chdir:
	/* These syscalls are voided in enter.c; make sure the
	 * tracee always sees a 0 return value even on kernels where
	 * the SYSCALL_AVOIDER trick leaks -ENOSYS through.  */
	case PR_unshare:
	case PR_setns:
	case PR_mount:
	case PR_umount:
	case PR_umount2:
	case PR_pivot_root:
		/* These syscalls are fully emulated, see enter.c for details
		 * (like errors).  */
		status = 0;
		break;

	case PR_rename:
	case PR_renameat: {
		char old_path[PATH_MAX];
		char new_path[PATH_MAX];
		ssize_t old_length;
		ssize_t new_length;
		Comparison comparison;
		Reg old_reg;
		Reg new_reg;
		char *tmp;

		/* Error reported by the kernel.  */
		if ((int) syscall_result < 0)
			goto end;

		if (syscall_number == PR_rename) {
			old_reg = SYSARG_1;
			new_reg = SYSARG_2;
		}
		else {
			old_reg = SYSARG_2;
			new_reg = SYSARG_4;
		}

		/* Get the old path, then convert it to the same
		 * "point-of-view" as tracee->fs->cwd (guest).  */
		status = read_path(tracee, old_path, peek_reg(tracee, MODIFIED, old_reg));
		if (status < 0)
			break;

		status = detranslate_path(tracee, old_path, NULL);
		if (status < 0)
			break;
		old_length = (status > 0 ? status - 1 : (ssize_t) strlen(old_path));

		/* Nothing special to do if the moved path is not the
		 * current working directory.  */
		comparison = compare_paths(old_path, tracee->fs->cwd);
		if (comparison != PATH1_IS_PREFIX && comparison != PATHS_ARE_EQUAL) {
			status = 0;
			break;
		}

		/* Get the new path, then convert it to the same
		 * "point-of-view" as tracee->fs->cwd (guest).  */
		status = read_path(tracee, new_path, peek_reg(tracee, MODIFIED, new_reg));
		if (status < 0)
			break;

		status = detranslate_path(tracee, new_path, NULL);
		if (status < 0)
			break;
		new_length = (status > 0 ? status - 1 : (ssize_t) strlen(new_path));

		/* Sanity check.  */
		if (strlen(tracee->fs->cwd) >= PATH_MAX) {
			status = 0;
			break;
		}
		strcpy(old_path, tracee->fs->cwd);

		/* Update the virtual current working directory.  */
		substitute_path_prefix(old_path, old_length, new_path, new_length);

		tmp = talloc_strdup(tracee->fs, old_path);
		if (tmp == NULL) {
			status = -ENOMEM;
			break;
		}

		TALLOC_FREE(tracee->fs->cwd);
		tracee->fs->cwd = tmp;

		status = 0;
		break;
	}

	case PR_readlink:
	case PR_readlinkat: {
		char referee[PATH_MAX];
		char referer[PATH_MAX];
		size_t old_size;
		size_t new_size;
		size_t max_size;
		word_t input;
		word_t output;
		struct readlink_proc_fd_state proc_fd = {
			.pid = 0, .fd = -1, .host_path = referee, .substituted = false,
		};

		/* Error reported by the kernel.  */
		if ((int) syscall_result < 0)
			goto end;

		old_size = syscall_result;

		if (syscall_number == PR_readlink) {
			output   = peek_reg(tracee, ORIGINAL, SYSARG_2);
			max_size = peek_reg(tracee, ORIGINAL, SYSARG_3);
			input    = peek_reg(tracee, MODIFIED, SYSARG_1);
		}
		else {
			output   = peek_reg(tracee, ORIGINAL,  SYSARG_3);
			max_size = peek_reg(tracee, ORIGINAL, SYSARG_4);
			input    = peek_reg(tracee, MODIFIED, SYSARG_2);
		}

		if (max_size > PATH_MAX)
			max_size = PATH_MAX;

		if (max_size == 0) {
			status = -EINVAL;
			break;
		}

		/* The kernel does NOT put the NULL terminating byte for
		 * readlink(2).  */
		status = read_data(tracee, referee, output, old_size);
		if (status < 0)
			break;
		referee[old_size] = '\0';

		/* Not optimal but safe (path is fully translated).  */
		status = read_path(tracee, referer, input);
		if (status < 0)
			break;

		if (status >= PATH_MAX) {
			status = -ENAMETOOLONG;
			break;
		}

		if (status == 1) {
			/* Empty path was passed (""),
			 * indicating that path is pointed to by fd passed in first argument */
			word_t dirfd = peek_reg(tracee, ORIGINAL, SYSARG_1);
			if (syscall_number == PR_readlink || dirfd < 0) {
				status = -EBADF;
				break;
			}
			proc_fd.pid = tracee->pid;
			proc_fd.fd  = (int) dirfd;
			status = readlink_proc_pid_fd(tracee->pid, dirfd, referer);
			if (status < 0)
				break;
		}
		else {
			/* Note the descriptor when the tracee read the content
			 * of "/proc/<PID>/fd/<FD>": extensions may report it
			 * differently than the kernel does.  Remember: "/proc"
			 * paths were canonicalized, "self" included.  */
			int fd_pid;
			int fd_number;
			char extra;

			if (sscanf(referer, "/proc/%d/fd/%d%c", &fd_pid, &fd_number, &extra) == 2
			    && fd_number >= 0) {
				proc_fd.pid = (pid_t) fd_pid;
				proc_fd.fd  = fd_number;
			}
		}

		/* If the kernel filled the whole output buffer, the symlink
		 * content was truncated to fit.  Detranslating a truncated
		 * host path yields a wrong, wrongly-short guest path -- and
		 * callers that only enlarge their buffer when readlink(2)
		 * returns exactly the buffer size (bubblewrap's
		 * readlink_malloc, glibc realpath, ...) never notice and
		 * silently use the broken path.  Host paths are much longer
		 * than the guest paths they map to (deep proot-distro rootfs
		 * prefix), so short guest targets truncate easily.  Re-read
		 * the link with a full-size buffer (referer is the translated
		 * host path) so the detranslation below sees the real target;
		 * readlink() simply fails for a non-symlink referer, leaving
		 * the original content untouched.  */
		if (old_size == max_size) {
			ssize_t full = readlink(referer, referee, sizeof(referee) - 1);
			if (full > 0) {
				referee[full] = '\0';
				old_size = (size_t) full;
			}
		}

		/* Let extensions report another path for this descriptor;
		 * link2symlink names the file the way the tracee opened it
		 * instead of the way it is stored in the l2s directory.  */
		if (proc_fd.fd >= 0) {
			status = notify_extensions(tracee, READLINK_PROC_FD, (intptr_t) &proc_fd, 0);
			if (status < 0)
				break;
		}

		status = detranslate_path(tracee, referee, referer);
		if (status < 0)
			break;

		/* The original path doesn't require any transformation, i.e
		 * it is a symetric binding.  */
		if (status == 0) {
			/* ... unless its content was substituted just above,
			 * in which case the tracee has to be told about it.  */
			if (!proc_fd.substituted)
				goto end;
			status = strlen(referee) + 1;
		}

		/* Overwrite the path.  Note: the output buffer might be
		 * initialized with zeros but it was updated with the kernel
		 * result, and then with the detranslated result.  This later
		 * might be shorter than the former, so it's safier to add a
		 * NULL terminating byte when possible.  This problem was
		 * exposed by IDA Demo 6.3.  */
		if ((size_t) status < max_size) {
			new_size = status - 1;
			status = write_data(tracee, output, referee, status);
		}
		else {
			new_size = max_size;
			status = write_data(tracee, output, referee, max_size);
		}
		if (status < 0)
			break;

		/* The value of "status" is used to update the returned value
		 * in translate_syscall_exit().  */
		status = new_size;
		break;
	}

#if defined(ARCH_X86_64)
	case PR_uname: {
		struct utsname utsname;
		word_t address;
		size_t size;

		if (get_abi(tracee) != ABI_2)
			goto end;

		/* Error reported by the kernel.  */
		if ((int) syscall_result < 0)
			goto end;

		address = peek_reg(tracee, ORIGINAL, SYSARG_1);

		status = read_data(tracee, &utsname, address, sizeof(utsname));
		if (status < 0)
			break;

		/* Some 32-bit programs like package managers can be
		 * confused when the kernel reports "x86_64".  */
		size = sizeof(utsname.machine);
		strncpy(utsname.machine, "i686", size);
		utsname.machine[size - 1] = '\0';

		status = write_data(tracee, address, &utsname, sizeof(utsname));
		if (status < 0)
			break;

		status = 0;
		break;
	}
#endif

	case PR_execve:
	case PR_execveat:
		translate_execve_exit(tracee);
		goto end;

	case PR_openat2:
	case PR_openat:
	case PR_open: {
		/* Track /proc/self/auxv opens so read() results can be patched.
		 * Needed on kernels < 6.4 where prctl(PR_GET_AUXV) is absent and
		 * rustix falls back to reading /proc/self/auxv directly. */
		char path_buf[sizeof("/proc/self/auxv")];
		Reg path_reg = (syscall_number == PR_open) ? SYSARG_1 : SYSARG_2;

		/* See translate_open_path().  */
		if (tracee->opened_guest_path != NULL) {
			if ((int) syscall_result >= 0)
				remember_fd_path(tracee, tracee->pid, (int) syscall_result,
						 tracee->opened_guest_path);
			TALLOC_FREE(tracee->opened_guest_path);
		}

		if ((int) syscall_result < 0)
			goto end;
		if (tracee->execfn_addr == 0)
			goto end;
		if (read_string(tracee, path_buf,
		                peek_reg(tracee, ORIGINAL, path_reg),
		                sizeof(path_buf)) <= 0)
			goto end;
		if (strcmp(path_buf, "/proc/self/auxv") != 0)
			goto end;

		tracee->auxv_fd = (int) syscall_result;
		tracee->sysexit_pending = true;
		tracee->restart_how = PTRACE_SYSCALL;
		goto end;
	}

	case PR_read: {
		/* Patch AT_EXECFN in data read from /proc/self/auxv. */
		word_t fd, buf_addr, result, offset, entry_size, type;

		if (tracee->auxv_fd < 0 || tracee->execfn_addr == 0)
			goto end;

		result = syscall_result;
		if ((word_t) result == 0 || (ssize_t) result < 0)
			goto end;

		fd = peek_reg(tracee, ORIGINAL, SYSARG_1);
		if ((int) fd != tracee->auxv_fd)
			goto end;

		/* close(2) is seen only when it happens to stop (see
		 * the enter stage), so this number may refer to another
		 * file by now: "/proc/<PID>/auxv" is what the kernel
		 * reports for "/proc/self/auxv".  */
		{
			char link[PATH_MAX];
			size_t length;

			if (   readlink_proc_pid_fd(tracee->pid, (int) fd, link) < 0
			    || strncmp(link, "/proc/", strlen("/proc/")) != 0
			    || (length = strlen(link)) < strlen("/auxv")
			    || strcmp(link + length - strlen("/auxv"), "/auxv") != 0) {
				tracee->auxv_fd = -1;
				goto end;
			}
		}

		buf_addr   = peek_reg(tracee, ORIGINAL, SYSARG_2);
		entry_size = 2 * sizeof_word(tracee);

		for (offset = 0; offset + entry_size <= result; offset += entry_size) {
			errno = 0;
			type = peek_word(tracee, buf_addr + offset);
			if (errno != 0)
				break;
			if (type == AT_NULL)
				break;
			if (type == AT_EXECFN) {
				poke_word(tracee, buf_addr + offset + sizeof_word(tracee),
				          tracee->execfn_addr);
				break;
			}
		}

		/* Stay in PTRACE_SYSCALL mode to intercept the next
		 * read(2) -- not filtered -- or close(2) of auxv_fd.  */
		tracee->sysexit_pending = true;
		tracee->restart_how = PTRACE_SYSCALL;
		goto end;
	}

	case PR_prctl: {
#ifndef PR_GET_AUXV
#define PR_GET_AUXV 0x41555856
#endif
		word_t option;
		word_t buf_addr;
		word_t buf_max;
		word_t offset;
		word_t entry_size;
		word_t type;

		option = peek_reg(tracee, ORIGINAL, SYSARG_1);

		/* Record the tracee's own request for the "no new privileges"
		 * flag so a later PR_GET_NO_NEW_PRIVS (answered at sysenter)
		 * reports the guest's intent rather than the flag PRoot set
		 * itself.  A successful call implies arg2 == 1, the only value
		 * the kernel accepts.  PRoot sets the real flag in the launch
		 * child before the initial execve (see enable_syscall_filtering),
		 * so only count calls made once the guest program is running
		 * (tracee->seen_execve); the flag is a one-way latch and is
		 * never cleared, matching the kernel's fork/execve semantics. */
		if (option == PR_SET_NO_NEW_PRIVS) {
			if (tracee->seen_execve && (int) syscall_result == 0)
				tracee->no_new_privs = true;
			goto end;
		}

		/* Only intercept PR_GET_AUXV. */
		if (option != PR_GET_AUXV)
			goto end;

		/* Error or no execfn to fix: nothing to do. */
		if ((int) syscall_result < 0)
			goto end;
		if (tracee->execfn_addr == 0)
			goto end;

		/* PR_GET_AUXV returns the auxv size; if it exceeds the buffer
		 * arg, the kernel did not write anything (buffer too small). */
		buf_max = peek_reg(tracee, ORIGINAL, SYSARG_3);
		if (syscall_result > buf_max)
			goto end;

		/* Scan the returned auxv buffer for AT_EXECFN and patch its
		 * value to point to argv[0] instead of the loader temp file. */
		buf_addr   = peek_reg(tracee, ORIGINAL, SYSARG_2);
		entry_size = 2 * sizeof_word(tracee);

		for (offset = 0; offset + entry_size <= syscall_result; offset += entry_size) {
			errno = 0;
			type = peek_word(tracee, buf_addr + offset);
			if (errno != 0)
				break;
			if (type == AT_NULL)
				break;
			if (type == AT_EXECFN) {
				poke_word(tracee, buf_addr + offset + sizeof_word(tracee),
					  tracee->execfn_addr);
				break;
			}
		}
		goto end;
	}

	case PR_ptrace:
		status = translate_ptrace_exit(tracee);
		break;

	case PR_wait4:
	case PR_waitpid:
		if (tracee->as_ptracer.waits_in != WAITS_IN_PROOT)
			goto end;

		status = translate_wait_exit(tracee);
		break;

	case PR_setrlimit:
	case PR_prlimit64:
		/* Error reported by the kernel.  */
		if ((int) syscall_result < 0)
			goto end;

		status = translate_setrlimit_exit(tracee, syscall_number == PR_prlimit64);
		if (status < 0)
			break;

		/* Don't overwrite the syscall result.  */
		goto end;
	
	case PR_utime:
		if ((int) syscall_result == -ENOSYS)
		{
			fix_and_restart_enosys_syscall(tracee);
		}
		goto end;

	case PR_statfs:
	case PR_statfs64: {
		/* Possibly fake that /dev/shm is living on tmpfs */
		char devshm_path[PATH_MAX];
		char statfs_path[PATH_MAX];

		/* Only perform changes to result of successful syscall
		 * (that is, path was valid, it doesn't have to point
		 * to mount root) */
		if (syscall_result != 0) {
			goto end;
		}

		if (translate_path(tracee, devshm_path, AT_FDCWD, "/dev/shm", true) < 0) {
			VERBOSE(tracee, 5, "/dev/shm is not mounted, not changing statfs() result");
			goto end;
		}

		if (read_path(tracee, statfs_path, peek_reg(tracee, MODIFIED, SYSARG_1)) < 0) {
			VERBOSE(tracee, 5, "statfs() exit couldn't read statfs_path");
			goto end;
		}

		Comparison comparison = compare_paths(devshm_path, statfs_path);
		if (comparison == PATHS_ARE_EQUAL || comparison == PATH1_IS_PREFIX) {
			VERBOSE(tracee, 5, "Updating statfs() result to fake tmpfs /dev/shm");
			/* Write TMPFS_MAGIC at beginning of statfs structure.
			 *
			 * (It's at beginning of structure regardless of syscall variant
			 * (statfs vs statfs64) and architecture bitness
			 * (on 64 bit this field is 8 bytes long, but as long as it's
			 * little endian, it will need only first 4 bytes to be modified,
			 * as next 4 bytes will always be 0))
			 * */
			word_t stat_addr = peek_reg(tracee, ORIGINAL, syscall_number == PR_statfs64 ? SYSARG_3 : SYSARG_2);
			int write_status = write_data(tracee, stat_addr, "\x94\x19\x02\x01", 4);
			if (write_status < 0) {
				VERBOSE(tracee, 5, "Updating statfs() result failed");
			}
		}
		else {
			VERBOSE(tracee, 5, "statfs() not for /dev/shm, not changing result");
		}

		goto end;
	}

	case PR_statx:
		status = handle_statx_syscall(tracee, false);
		break;

#ifdef __ANDROID__
	case PR_mprotect:
		handle_mprotect_exit(tracee);
		goto end;
#endif

	case PR_pipe:
	case PR_pipe2: {
		int fds[2];

		if ((int) syscall_result != 0)
			goto end;

#if defined(ARCH_SH4)
		/* pipe(2) returns the descriptors in registers there.  */
		if (syscall_number == PR_pipe)
			goto end;
#endif

		if (read_data(tracee, fds, peek_reg(tracee, ORIGINAL, SYSARG_1), sizeof(fds)) < 0)
			goto end;

		/* See pipe_shadow.c.  */
		shadow_new_pipe(tracee->pid, fds[0]);
		goto end;
	}

	case PR_ioctl:
		if (peek_reg(tracee, ORIGINAL, SYSARG_2) == _IOW(0x94, 9, int) /* FICLONE */ &&
				(int) peek_reg(tracee, CURRENT, SYSARG_RESULT) == -EACCES) {
			poke_reg(tracee, SYSARG_RESULT, -EOPNOTSUPP);
		}
		goto end;

	case PR_socket:
		/* Record the fd we substituted for an AF_NETLINK request,
		 * or the NETLINK_ROUTE socket the host granted as is.  */
		record_netlink_socket(tracee, (int) syscall_result);
		goto end;

	case PR_bind:
	case PR_connect:
		/* The substitute of a fake netlink socket was connected
		 * to PRoot instead.  */
		if (tracee->pending_netlink_connect)
			finish_fake_netlink_connect(tracee, (int) peek_reg(tracee, ORIGINAL, SYSARG_1));

		/* The socket was bound to a temporary path, see
		 * prepare_long_bind().  */
		if (tracee->pending_bind != NULL) {
			status = finish_socket_bind(tracee, (int) syscall_result);
			break;
		}
		goto end;

	case PR_recvfrom:
	case PR_recvmsg:
		/* Turn the kernel's refusal to reconfigure a network
		 * namespace the tracee doesn't really have into an ack.  */
		if (syscall_number == PR_recvfrom)
			handle_netlink_reply_exit(tracee, (int) peek_reg(tracee, ORIGINAL, SYSARG_1), false,
						  peek_reg(tracee, ORIGINAL, SYSARG_2),
						  peek_reg(tracee, ORIGINAL, SYSARG_3),
						  (int) peek_reg(tracee, ORIGINAL, SYSARG_4));
		else
			handle_netlink_reply_exit(tracee, (int) peek_reg(tracee, ORIGINAL, SYSARG_1), true,
						  peek_reg(tracee, ORIGINAL, SYSARG_2), 0,
						  (int) peek_reg(tracee, ORIGINAL, SYSARG_3));

		/* The guest can reply to the source of the message, see
		 * translate_recvfrom_exit().  */
		if (syscall_number == PR_recvfrom)
			translate_recvfrom_exit(tracee, peek_reg(tracee, ORIGINAL, SYSARG_5),
						peek_reg(tracee, ORIGINAL, SYSARG_6),
						(int) syscall_result);
		else
			translate_recvmsg_exit(tracee, peek_reg(tracee, ORIGINAL, SYSARG_2),
					       (int) syscall_result);
		goto end;

	case PR_recvmmsg:
	case PR_recvmmsg_time64:
		/* See case PR_recvfrom.  */
		translate_recvmmsg_exit(tracee, peek_reg(tracee, ORIGINAL, SYSARG_2),
					(int) syscall_result);
		goto end;

	case PR_chroot:
		/* The kernel made chroot("/") instead, to tell whether
		 * the tracee may make chroot(2), see the enter stage.  */
		if ((int) syscall_result != 0 && (int) syscall_result != -EPERM)
			goto end;

		status = apply_emulated_chroot(tracee, peek_reg(tracee, ORIGINAL, SYSARG_1),
					       (int) syscall_result == 0);
		break;

	default:
		goto end;
	}

	poke_reg(tracee, SYSARG_RESULT, (word_t) status);

end:
	status = notify_extensions(tracee, SYSCALL_EXIT_END, 0, 0);
	if (status < 0)
		poke_reg(tracee, SYSARG_RESULT, (word_t) status);
}
