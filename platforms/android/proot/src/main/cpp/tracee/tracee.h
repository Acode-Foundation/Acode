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

#ifndef TRACEE_H
#define TRACEE_H

#include <sys/types.h> /* pid_t, size_t, */
#include <sys/user.h>  /* struct user*, */
#include <stdbool.h>   /* bool,  */
#include <sys/queue.h> /* LIST_*, */
#include <sys/ptrace.h>/* enum __ptrace_request */
#include <talloc.h>    /* talloc_*, */
#include <stdint.h>    /* *int*_t, */

#include "arch.h" /* word_t, user_regs_struct, HAS_POKEDATA_WORKAROUND */
#include "compat.h"

typedef enum {
	CURRENT  = 0,
	ORIGINAL = 1,
	MODIFIED = 2,
	ORIGINAL_SECCOMP_REWRITE = 3,
	NB_REG_VERSION
} RegVersion;

struct bindings;
struct load_info;
struct extensions;
struct chained_syscalls;
struct netlink_fds;

/* Information related to a file-system name-space.  */
typedef struct {
	struct {
		/* List of bindings as specified by the user but not canonicalized yet.  */
		struct bindings *pending;

		/* List of bindings canonicalized and sorted in the "guest" order.  */
		struct bindings *guest;

		/* List of bindings canonicalized and sorted in the "host" order.  */
		struct bindings *host;
	} bindings;

	/* Current working directory, à la /proc/self/pwd.  */
	char *cwd;

	/* Host path of the current working directory, when a mount
	 * PRoot emulated covered it, NULL otherwise.  The kernel keeps
	 * the directory a process is in when something is mounted over
	 * it, getcwd(2) keeps reporting its path, although that path
	 * leads elsewhere now: under the mount.  */
	char *covered_cwd;
} FileSystemNameSpace;

/* Virtual heap, emulated with a regular memory mapping.  */
typedef struct {
	word_t base;
	size_t size;
	bool disabled;
} Heap;

/* Information related to a tracee process. */
typedef struct tracee {
	/**********************************************************************
	 * Private resources                                                  *
	 **********************************************************************/

	/* Link for the list of all tracees.  */
	LIST_ENTRY(tracee) link;

	/* Process identifier. */
	pid_t pid;

	/* Unique tracee identifier. */
	uint64_t vpid;

	/* Is it currently running or not?  */
	bool running;

	/* Is this tracee ready to be freed?  TODO: move to a list
	 * dedicated to terminated tracees instead.  */
	bool terminated;

	/* Whether termination of this tracee implies an immediate kill
	 * of all tracees. */
	bool killall_on_exit;

	/* Parent of this tracee, NULL if none.  */
	struct tracee *parent;

	/* Is it a "clone", i.e has the same parent as its creator.  */
	bool clone;

	/* Set when the current clone(2)/clone3(2) had CLONE_NEW* flags
	 * stripped (see translate_syscall_enter); the new child should
	 * get its own copy of the bindings so emulated mount(2) calls
	 * stay scoped to the would-be namespace.  Reset once consumed.  */
	bool clone_stripped_newns;

	/* Same for CLONE_NEWNET, propagated to the new child as
	 * "fake_netns" below.  Reset once consumed.  */
	bool clone_stripped_newnet;

	/* Set once this tracee asked for a network namespace of its own
	 * -- clone(2) or unshare(2) with CLONE_NEWNET -- and PRoot
	 * pretended it got one.  Inherited by children, which would
	 * share that namespace.  */
	bool fake_netns;

	/* Emulation of AF_NETLINK / NETLINK_ROUTE sockets for
	 * sandbox helpers like bubblewrap that try to bring up the
	 * loopback interface inside their would-be net namespace, and
	 * for everything that lists the network interfaces where the
	 * host denies AF_NETLINK.  netlink_fds tells which descriptors
	 * are NETLINK_ROUTE sockets PRoot emulates something about:
	 * the ones it silently redirected from AF_NETLINK to
	 * AF_UNIX/SOCK_DGRAM, and the real ones the ack emulation
	 * below watches.  It follows the descriptor table of the
	 * kernel, so all the tracees that share one (CLONE_FILES)
	 * share it too; see syscall/netlink_fds.c, and enter.c /
	 * exit.c for the intercepts.
	 *
	 * The pending_* flags carry the socket(2) PRoot is handling,
	 * or the bind(2) / connect(2) of a fake socket, from its enter
	 * stage to its exit stage.  A real socket lives
	 * in the host's network namespace, where a tracee has no
	 * CAP_NET_ADMIN, so the requests a fake_netns tracee sends to
	 * configure "its" namespace over it come back as
	 * NLMSG_ERROR(-EPERM), and are turned into a plain ack (see
	 * handle_netlink_reply_exit).  */
	struct netlink_fds *netlink_fds;
	bool pending_fake_netlink_socket;
	bool pending_real_netlink_socket;
	bool pending_netlink_connect;

	/* The bind(2) of a socket whose host path is too long for
	 * sun_path, from its enter stage to its exit stage, see
	 * syscall/socket.c.  */
	struct PendingBind *pending_bind;

	/* The sizes of the buffers where the kernel reports the
	 * sources of the messages a recvfrom(2), recvmsg(2) or
	 * recvmmsg(2) receives, from its enter stage to its exit stage,
	 * see syscall/socket.c.  */
	uint32_t *recv_name_sizes;

	/* Support for ptrace emulation (tracer side).  */
	struct {
		size_t nb_ptracees;
		LIST_HEAD(zombies, tracee) zombies;

		pid_t wait_pid;
		word_t wait_options;

		enum {
			DOESNT_WAIT = 0,
			WAITS_IN_KERNEL,
			WAITS_IN_PROOT
		} waits_in;
	} as_ptracer;

	/* Support for ptrace emulation (tracee side).  */
	struct {
		struct tracee *ptracer;

		struct {
			#define STRUCT_EVENT struct { int value; bool pending; }

			STRUCT_EVENT proot;
			STRUCT_EVENT ptracer;
		} event4;

		bool tracing_started;
		bool ignore_loader_syscalls;
		bool ignore_syscalls;
		word_t options;
		bool is_zombie;
	} as_ptracee;

	/* Current status:
	 *        0: enter syscall
	 *        1: exit syscall no error
	 *   -errno: exit syscall with error.  */
	int status;

#define IS_IN_SYSENTER(tracee) ((tracee)->status == 0)
#define IS_IN_SYSEXIT(tracee) (!IS_IN_SYSENTER(tracee))
#define IS_IN_SYSEXIT2(tracee, sysnum) (IS_IN_SYSEXIT(tracee) \
				     && get_sysnum((tracee), ORIGINAL) == sysnum)

	/* How this tracee is restarted.  */
#ifdef __GLIBC__
	enum __ptrace_request
#else
	int
#endif
		restart_how, last_restart_how;

	/* Value of the tracee's general purpose registers.  */
	struct user_regs_struct _regs[NB_REG_VERSION];
	bool _regs_were_changed;
	bool restore_original_regs;
	bool restore_original_regs_after_seccomp_event;

	/* True when the event loop already fetched the current
	 * registers during this very stop, for translate_syscall()
	 * not to fetch them again.  Reset whenever the tracee is
	 * restarted.  */
	bool regs_fetched_at_stop;

	/* True when the fork-like syscall which created the child
	 * being registered is one PRoot runs in place of another, that
	 * the outer seccomp policy rejected: fork(2) is run as clone(2)
	 * with other arguments, see handle_seccomp_event_common().  Set
	 * by new_child(), consumed by attach_child().  */
	bool fork_rewritten_after_seccomp;

	/* True until the first stop of a child created that way: it
	 * then gets back the registers its parent had before the
	 * rewrite, as the parent does at the exit stage, see
	 * restore_child_regs_after_seccomp().  */
	bool restore_regs_at_first_stop;

	/* State for the special handling of SIGSTOP.  */
	enum {
		SIGSTOP_IGNORED = 0,  /* Ignore SIGSTOP (once the parent is known).  */
		SIGSTOP_ALLOWED,      /* Allow SIGSTOP (once the parent is known).   */
		SIGSTOP_PENDING,      /* Block SIGSTOP until the parent is unknown.  */
	} sigstop;

	/* True if next SIGSYS caused by seccomp should be silently dropped
	 * without affecting state of any registers.  */
	bool skip_next_seccomp_signal;

	/* True when the sysenter stage voided the current syscall into a
	 * number the host kernel cancels instead of executing.  Such a
	 * syscall reports no sysenter ptrace stop, only a sysexit one, so
	 * the event loop must not expect the former.  Set at the end of
	 * the sysenter stage by translate_syscall().  */
	bool voided_syscall_cancelled;

	/* True when an outer-seccomp SIGSYS was preceded by a synthesized
	 * sysexit (translate_syscall) that may have poked SYSARG_RESULT.  On
	 * ARM/ARM64 SYSARG_RESULT aliases SYSARG_1, so the blocked syscall's
	 * first argument must be restored from the entry snapshot before it is
	 * emulated or restarted.  See handle_seccomp_event().  */
	bool restore_sysarg1_after_sigsys;

	/* Context used to collect all the temporary dynamic memory
	 * allocations.  */
	TALLOC_CTX *ctx;

	/* Context used to collect all dynamic memory allocations that
	 * should be released once this tracee is freed.  */
	TALLOC_CTX *life_context;

	/* Note: I could rename "ctx" in "event_span" and
	 * "life_context" in "life_span".  */

	/* Specify the type of the final component during the
	 * initialization of a binding.  This variable is first
	 * defined in bind_path() then used in build_glue().  */
	mode_t glue_type;

	/* During a sub-reconfiguration, the new setup is relatively
	 * to @tracee's file-system name-space.  Also, @paths holds
	 * its $PATH environment variable in order to emulate the
	 * execvp(3) behavior.  */
	struct {
		struct tracee *tracee;
		const char *paths;
	} reconf;

	/* Unrequested syscalls inserted by PRoot after an actual
	 * syscall.  */
	struct {
		struct chained_syscalls *syscalls;
		bool force_final_result;
		word_t final_result;
		enum {
			SYSNUM_WORKAROUND_INACTIVE,
			SYSNUM_WORKAROUND_PROCESS_FAULTY_CALL,
			SYSNUM_WORKAROUND_PROCESS_REPLACED_CALL
		} sysnum_workaround_state;
		int suppressed_signal;
#ifdef __ANDROID__
		enum {
			MPROTECT_SPLIT_NONE = 0,
			MPROTECT_SPLIT_PENDING,
			MPROTECT_SPLIT_RETRYING,
		} mprotect_split_state;
#endif
	} chain;

	/* Load info generated during execve sysenter and used during
	 * execve sysexit.  */
	struct load_info *load_info;

	/* Address of argv[0] string in the tracee's initial stack, captured
	 * at execve sysexit. Used to fix AT_EXECFN in prctl(PR_GET_AUXV)
	 * responses: the kernel's saved auxv has AT_EXECFN pointing to the
	 * loader temp file, but we want it to point to the actual program name. */
	word_t execfn_addr;

	/* fd the tracee used to open /proc/self/auxv, tracked so that read()
	 * calls on it can have AT_EXECFN patched (fallback for kernels < 6.4
	 * that don't support prctl(PR_GET_AUXV)). -1 when not active. */
	int auxv_fd;

	/* Guest path the open(2)-like syscall being made opens, for the
	 * descriptor it returns to be remembered at the exit stage, see
	 * remember_fd_path().  NULL when there's nothing to remember.  */
	char *opened_guest_path;

	/* True while the openat(2) this tracee is entering is the one
	 * PRoot made of an openat2(2), at its sysenter stage or once the
	 * outer seccomp policy rejected it (see handle_seccomp_event()).  */
	bool opening_with_openat2;

#ifdef HAS_POKEDATA_WORKAROUND
	word_t pokedata_workaround_stub_addr;
	bool pokedata_workaround_cancelled_syscall;
	bool pokedata_workaround_relaunched_syscall;
#endif

#ifdef ARCH_ARM64
	/* Whether the syscalls of this tracee follow the ARM EABI, see
	 * get_abi().  Its registers tell their own layout instead,
	 * see is_aarch32_regs().  */
	bool is_aarch32;
#endif


	/**********************************************************************
	 * Private but inherited resources                                    *
	 **********************************************************************/

	/* Verbose level.  */
	int verbose;

	/* State of the seccomp acceleration for this tracee.  */
	enum { DISABLED = 0, DISABLING, ENABLED } seccomp;

	/* Ensure the sysexit stage is always hit under seccomp.  */
	bool sysexit_pending;

	/* True when the kernel reported a fork event of this tracee
	 * without the new child's PID; the child, created with
	 * pending_clone_flags and starting with the stack pointer
	 * pending_child_sp, is then registered later (see new_child()).  */
	bool pending_child;
	word_t pending_clone_flags;
	word_t pending_child_sp;

	/* If true, syscall entry was handled by seccomp and next SIGTRAP | 0x80
	 * has to be ignored as it's same syscall entry */
	bool seccomp_already_handled_enter;

	/* Whether the tracee itself requested the "no new privileges" flag
	 * via prctl(PR_SET_NO_NEW_PRIVS).  PRoot always sets the real kernel
	 * flag in the child before execve (it is a precondition for installing
	 * its seccomp filter), so prctl(PR_GET_NO_NEW_PRIVS) would otherwise
	 * report 1 even though the guest never asked for it.  This field lets
	 * PRoot report the guest's own intent instead, which is required by
	 * tools like sudo-rs that refuse to run when the flag appears set. */
	bool no_new_privs;

	/* Set once the tracee has gone through its initial execve, i.e. once
	 * the guest program is actually running.  Used to ignore the
	 * PR_SET_NO_NEW_PRIVS that PRoot performs itself in the launch child
	 * (before that execve) when tracking @no_new_privs. */
	bool seen_execve;

	/**********************************************************************
	 * Shared or private resources, depending on the CLONE_FS/VM flags.   *
	 **********************************************************************/

	/* Information related to a file-system name-space.  */
	FileSystemNameSpace *fs;

	/* Virtual heap, emulated with a regular memory mapping.  */
	Heap *heap;


	/**********************************************************************
	 * Shared resources until the tracee makes a call to execve().        *
	 **********************************************************************/

	/* Path to the executable, à la /proc/self/exe.  */
	char *exe;
	char *new_exe;
	char *host_exe;


	/**********************************************************************
	 * Shared or private resources, depending on the (re-)configuration   *
	 **********************************************************************/

	/* Runner command-line.  */
	char **qemu;
	bool skip_proot_loader;

	/* Path to glue between the guest rootfs and the host rootfs.  */
	const char *glue;

	/* List of extensions enabled for this tracee.  */
	struct extensions *extensions;


	/**********************************************************************
	 * Shared but read-only resources                                     *
	 **********************************************************************/

	/* For the mixed-mode, the guest LD_LIBRARY_PATH is saved
	 * during the "guest -> host" transition, in order to be
	 * restored during the "host -> guest" transition (only if the
	 * host LD_LIBRARY_PATH hasn't changed).  */
	const char *host_ldso_paths;
	const char *guest_ldso_paths;

	/* For diagnostic purpose.  */
	const char *tool_name;

} Tracee;

#define HOST_ROOTFS "/host-rootfs"

#define TRACEE(a) talloc_get_type_abort(talloc_parent(talloc_parent(a)), Tracee)

extern Tracee *get_tracee(const Tracee *tracee, pid_t pid, bool create);
extern Tracee *get_first_tracee(void);
extern Tracee *get_stopped_ptracee(const Tracee *ptracer, pid_t pid,
				bool only_with_pevent, word_t wait_options);
extern bool has_ptracees(const Tracee *ptracer, pid_t pid, word_t wait_options);
extern int new_child(Tracee *parent, word_t clone_flags);
extern int unshare_fs(Tracee *tracee, bool new_mount_ns);
extern int read_proc_status_ids(pid_t pid, pid_t *tgid, pid_t *ppid, pid_t *tracer);
extern Tracee *get_execve_tracee(Tracee *leader);
extern void resolve_pending_child(Tracee *parent);
extern void adopt_held_children(void);
extern Tracee *new_dummy_tracee(TALLOC_CTX *context);
extern void terminate_tracee(Tracee *tracee);
extern void free_terminated_tracees();
extern int swap_config(Tracee *tracee1, Tracee *tracee2);
extern void kill_all_tracees();
extern bool were_all_tracees_killed();

typedef LIST_HEAD(tracees, tracee) Tracees;
extern Tracees *get_tracees_list_head();

#endif /* TRACEE_H */
