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

#include <sched.h>      /* CLONE_*,  */
#include <sys/types.h>  /* pid_t, */
#include <sys/ptrace.h> /* ptrace(1), PTRACE_*, */
#include <sys/types.h>  /* waitpid(2), */
#include <sys/wait.h>   /* waitpid(2), */
#include <sys/utsname.h> /* uname(2), */
#include <signal.h>     /* signal(2), SIG_DFL, */
#include <unistd.h>     /* fork(2), chdir(2), getpid(2), */
#include <string.h>     /* strcmp(3), */
#include <errno.h>      /* errno(3), */
#include <stdbool.h>    /* bool, true, false, */
#include <assert.h>     /* assert(3), */
#include <stdlib.h>     /* atexit(3), getenv(3), */
#include <talloc.h>     /* talloc_*, */
#include <inttypes.h>   /* PRI*, */

#include "tracee/event.h"
#include "tracee/seccomp.h"
#include "tracee/mem.h"
#include "cli/note.h"
#include "path/path.h"
#include "path/binding.h"
#include "syscall/syscall.h"
#include "syscall/seccomp.h"
#include "syscall/pipe_shadow.h"
#include "ptrace/wait.h"
#include "extension/extension.h"
#include "execve/elf.h"

#include "attribute.h"
#include "compat.h"

/* Not in compat.h: glibc >= 2.43 declares SYS_SECCOMP as an enum
 * constant in <signal.h>, so the fallback must only be seen once
 * <signal.h> has been included.  */
#ifndef SYS_SECCOMP
#define SYS_SECCOMP 1
#endif

static bool seccomp_after_ptrace_enter = false;
static bool seccomp_ptrace_event_supported = false;

/**
 * Return true if the running kernel is new enough to generate
 * PTRACE_EVENT_SECCOMP stops (requires Linux >= 3.5).  Old Android
 * kernels (e.g. 3.1.x nougat) backport SECCOMP_MODE_FILTER but
 * silently accept PTRACE_O_TRACESECCOMP option bits without actually
 * implementing the event, so we can't rely on PTRACE_SETOPTIONS alone.
 */
static bool kernel_supports_ptrace_event_seccomp(void)
{
	struct utsname uts;
	int major = 0, minor = 0;

	if (uname(&uts) < 0)
		return true; /* assume supported if uname fails */
	sscanf(uts.release, "%d.%d", &major, &minor);
	return (major > 3) || (major == 3 && minor >= 5);
}

/**
 * Start @tracee->exe with the given @argv[].  This function
 * returns -errno if an error occurred, otherwise 0.
 */
int launch_process(Tracee *tracee, char *const argv[])
{
	char *const default_argv[] = { "-sh", NULL };
	long status;
	pid_t pid;

	/* Set pokedata workaround stub addr if needed. */
	mem_prepare_before_first_execve(tracee);

	/* Warn about open file descriptors. They won't be
	 * translated until they are closed. */
	if (tracee->verbose > 0)
		list_open_fd(tracee);

	/* The child installs the seccomp filter, see below.  */
	remember_filtered_sysnums(tracee);

	pid = fork();
	switch(pid) {
	case -1:
		note(tracee, ERROR, SYSTEM, "fork()");
		return -errno;

	case 0: /* child */
		/* SIG_IGN survives fork(2) and execve(2), so an ignored
		 * SIGPIPE anywhere above proot is inherited by every
		 * process of the guest: write(2) then fails with EPIPE
		 * instead of quietly killing the writer, and pipelines
		 * whose reader exits early become noisy ("yes: standard
		 * output: Broken pipe" for `yes | head -1`, "bash: echo:
		 * write error: Broken pipe" for `echo <(echo a)`).  This
		 * is what guests get under proot-distro on Termux.  Give
		 * the guest the disposition it would have on a normal
		 * system, like container runtimes do.  */
		signal(SIGPIPE, SIG_DFL);

		/* Declare myself as ptraceable before executing the
		 * requested program. */
		status = ptrace(PTRACE_TRACEME, 0, NULL, NULL);
		if (status < 0) {
			note(tracee, ERROR, SYSTEM, "ptrace(TRACEME)");
			return -errno;
		}

		/* Synchronize with the tracer's event loop.  Without
		 * this trick the tracer only sees the "return" from
		 * the next execve(2) so PRoot wouldn't handle the
		 * interpreter/runner.  I also verified that strace
		 * does the same thing. */
		kill(getpid(), SIGSTOP);

		/* Improve performance by using seccomp mode 2, unless
		 * this support is explicitly disabled.  */
		if (getenv("PROOT_NO_SECCOMP") == NULL)
			(void) enable_syscall_filtering(tracee);

		/* Now process is ptraced, so the current rootfs is already the
		 * guest rootfs.  Note: Valgrind can't handle execve(2) on
		 * "foreign" binaries (ENOEXEC) but can handle execvp(3) on such
		 * binaries.  */
		execvp(tracee->exe, argv[0] != NULL ? argv : default_argv);
		return -errno;

	default: /* parent */
		/* We know the pid of the first tracee now.  */
		tracee->pid = pid;
		return 0;
	}

	/* Never reached.  */
	return -ENOSYS;
}

/* Send the KILL signal to all tracees when PRoot has received a fatal
 * signal.  */
static void kill_all_tracees2(int signum, siginfo_t *siginfo UNUSED, void *ucontext UNUSED)
{
	note(NULL, WARNING, INTERNAL, "signal %d received from process %d",
		signum, siginfo->si_pid);
	kill_all_tracees();

	/* Exit immediately for system signals (segmentation fault,
	 * illegal instruction, ...), otherwise exit cleanly through
	 * the event loop.  */
	if (signum != SIGQUIT)
		_exit(EXIT_FAILURE);
}

/* Interrupt waitpid(2) so the event loop gets a chance to run its
 * periodic work.  Nothing else to do here.  */
static void wakeup_event_loop(int signum UNUSED, siginfo_t *siginfo UNUSED, void *ucontext UNUSED)
{
}

/**
 * Helper for print_talloc_hierarchy().
 */
static void print_talloc_chunk(const void *ptr, int depth, int max_depth UNUSED,
			int is_ref, void *data UNUSED)
{
	const char *name;
	size_t count;
	size_t size;

	name = talloc_get_name(ptr);
	size = talloc_get_size(ptr);
	count = talloc_reference_count(ptr);

	if (depth == 0)
		return;

	while (depth-- > 1)
		fprintf(stderr, "\t");

	fprintf(stderr, "%-16s ", name);

	if (is_ref)
		fprintf(stderr, "-> %-8p", ptr);
	else {
		fprintf(stderr, "%-8p  %zd bytes  %zd ref'", ptr, size, count);

		if (name[0] == '$') {
			fprintf(stderr, "\t(\"%s\")", (char *)ptr);
		}
		if (name[0] == '@') {
			char **argv;
			int i;

			fprintf(stderr, "\t(");
			for (i = 0, argv = (char **)ptr; argv[i] != NULL; i++)
				fprintf(stderr, "\"%s\", ", argv[i]);
			fprintf(stderr, ")");
		}
		else if (strcmp(name, "Tracee") == 0) {
			fprintf(stderr, "\t(pid = %d, parent = %p)",
				((Tracee *)ptr)->pid, ((Tracee *)ptr)->parent);
		}
		else if (strcmp(name, "Bindings") == 0) {
			Tracee *tracee;

			tracee = TRACEE(ptr);

			if (ptr == tracee->fs->bindings.pending)
				fprintf(stderr, "\t(pending)");
			else if (ptr == tracee->fs->bindings.guest)
				fprintf(stderr, "\t(guest)");
			else if (ptr == tracee->fs->bindings.host)
				fprintf(stderr, "\t(host)");
		}
		else if (strcmp(name, "Binding") == 0) {
			Binding *binding = (Binding *)ptr;
			fprintf(stderr, "\t(%s:%s)", binding->host.path, binding->guest.path);
		}
	}

	fprintf(stderr, "\n");
}

/* Print on stderr the complete talloc hierarchy.  */
static void print_talloc_hierarchy(int signum, siginfo_t *siginfo UNUSED, void *ucontext UNUSED)
{
	switch (signum) {
	case SIGUSR1:
		talloc_report_depth_cb(NULL, 0, 100, print_talloc_chunk, NULL);
		break;

	case SIGUSR2:
		talloc_report_depth_file(NULL, 0, 100, stderr);
		break;

	default:
		break;
	}
}

static int last_exit_status = -1;

/**
 * Check if this instance of PRoot can *technically* handle @tracee.
 */
static void check_architecture(Tracee *tracee)
{
	struct utsname utsname;
	ElfHeader elf_header;
	char path[PATH_MAX];
	int status;

	if (tracee->exe == NULL)
		return;

	status = translate_path(tracee, path, AT_FDCWD, tracee->exe, false);
	if (status < 0)
		return;

	status = open_elf(path, &elf_header);
	if (status < 0)
		return;
	close(status);

	if (!IS_CLASS64(elf_header) || sizeof(word_t) == sizeof(uint64_t))
		return;

	note(tracee, ERROR, USER,
		"'%s' is a 64-bit program whereas this version of "
		"%s handles 32-bit programs only", path, tracee->tool_name);

	status = uname(&utsname);
	if (status < 0)
		return;

	if (strcmp(utsname.machine, "x86_64") != 0)
		return;
}

/**
 * Wait then handle any event from any tracee.  This function returns
 * the exit status of the last terminated program.
 */
int event_loop()
{
	struct sigaction signal_action;
	long status;
	int signum;

	/* Kill all tracees when exiting.  */
	status = atexit(kill_all_tracees);
	if (status != 0)
		note(NULL, WARNING, INTERNAL, "atexit() failed");

	/* All signals are blocked when the signal handler is called.
	 * SIGINFO is used to know which process has signaled us and
	 * RESTART is used to restart waitpid(2) seamlessly.  */
	bzero(&signal_action, sizeof(signal_action));
	signal_action.sa_flags = SA_SIGINFO | SA_RESTART;
	status = sigfillset(&signal_action.sa_mask);
	if (status < 0)
		note(NULL, WARNING, SYSTEM, "sigfillset()");

	/* Handle all signals.  */
	for (signum = 0; signum < SIGRTMAX; signum++) {
		switch (signum) {
		case SIGQUIT:
		case SIGILL:
		case SIGABRT:
		case SIGFPE:
		case SIGSEGV:
			/* Kill all tracees on abnormal termination
			 * signals.  This ensures no process is left
			 * untraced.  */
			signal_action.sa_sigaction = kill_all_tracees2;
			break;

		case SIGUSR1:
		case SIGUSR2:
			/* Print on stderr the complete talloc
			 * hierarchy, useful for debug purpose.  */
			signal_action.sa_sigaction = print_talloc_hierarchy;
			break;

		case SIGCHLD:
		case SIGCONT:
		case SIGSTOP:
		case SIGTSTP:
		case SIGTTIN:
		case SIGTTOU:
			/* The default action is OK for these signals,
			 * they are related to tty and job control.  */
			continue;

		default:
			/* Ignore all other signals, including
			 * terminating ones (^C for instance). */
			signal_action.sa_sigaction = (void *)SIG_IGN;
			break;
		}

		status = sigaction(signum, &signal_action, NULL);
		if (status < 0 && errno != EINVAL)
			note(NULL, WARNING, SYSTEM, "sigaction(%d)", signum);
	}

	/* Shadow pipes must be released even when no tracee is running:
	 * a writer blocked on a full pipe generates no ptrace event.
	 * SIGALRM is the loop's own wake-up call, so -- unlike the
	 * handlers above -- it must *not* restart waitpid(2).  Tracees
	 * are unaffected: they are forked before this point.  */
	bzero(&signal_action, sizeof(signal_action));
	signal_action.sa_flags = SA_SIGINFO;
	signal_action.sa_sigaction = wakeup_event_loop;
	status = sigfillset(&signal_action.sa_mask);
	if (status < 0)
		note(NULL, WARNING, SYSTEM, "sigfillset()");

	status = sigaction(SIGALRM, &signal_action, NULL);
	if (status < 0)
		note(NULL, WARNING, SYSTEM, "sigaction(SIGALRM)");

	while (1) {
		int tracee_status;
		Tracee *tracee;
		int saved_errno;
		int signal;
		pid_t pid;

		/* This is the only safe place to free tracees.  */
		free_terminated_tracees();

		/* Release shadow pipe read ends that are of no use
		 * anymore.  */
		shadow_pipes_reap();

		/* As long as shadows are held, wake up periodically to
		 * re-check them; the tracees concerned may all be
		 * blocked, in which case no event is ever coming.  The
		 * timer is disarmed as soon as waitpid(2) returns, so
		 * SIGALRM cannot interfere with the ptrace helpers that
		 * do their own waitpid(2).  */
		shadow_pipes_set_timer(shadow_pipes_held());

		/* Wait for the next tracee's stop. */
		pid = waitpid(-1, &tracee_status, __WALL);
		saved_errno = errno;
		shadow_pipes_set_timer(false);
		errno = saved_errno;

		if (pid < 0) {
			if (errno == EINTR)
				continue;
			if (errno != ECHILD) {
				note(NULL, ERROR, SYSTEM, "waitpid()");
				return EXIT_FAILURE;
			}
			break;
		}

		/* Get information about this tracee. */
		tracee = get_tracee(NULL, pid, true);
		assert(tracee != NULL);

		/* The execve(2) of a thread other than the leader of
		 * its process is reported with the PID of the leader
		 * (see get_execve_tracee()).  */
		if (WIFSTOPPED(tracee_status)
		    && (tracee_status & 0xfff00) >> 8 == (SIGTRAP | PTRACE_EVENT_EXEC << 8))
			tracee = get_execve_tracee(tracee);

		tracee->running = false;

		/* Fix up the registers of a new child at its first
		 * stop (see attach_child()), before anything looks at
		 * them, its ptracer included.  */
		if (WIFSTOPPED(tracee_status))
			restore_child_regs_after_seccomp(tracee);

		status = notify_extensions(tracee, NEW_STATUS, tracee_status, 0);
		if (status != 0)
			continue;

		if (tracee->as_ptracee.ptracer != NULL) {
			bool keep_stopped = handle_ptracee_event(tracee, tracee_status);
			if (keep_stopped)
				continue;
		}

		signal = handle_tracee_event(tracee, tracee_status);
		(void) restart_tracee(tracee, signal);
	}

	return last_exit_status;
}

/**
 * Handle the current event (@tracee_status) of the given @tracee.
 * This function returns the "computed" signal that should be used to
 * restart the given @tracee.
 */
int handle_tracee_event(Tracee *tracee, int tracee_status)
{
	static bool seccomp_detected = false;
	static bool seccomp_after_ptrace_enter_checked = false;
	long status;
	int signal;
	bool sysexit_necessary;

	if (!seccomp_after_ptrace_enter_checked) {
		seccomp_after_ptrace_enter = getenv("PROOT_ASSUME_NEW_SECCOMP") != NULL;
		seccomp_after_ptrace_enter_checked = true;
	}

	/* When seccomp is enabled, all events are restarted in
	 * non-stop mode, but this default choice could be overwritten
	 * later if necessary.  The check against "sysexit_pending"
	 * ensures PTRACE_SYSCALL (used to hit the exit stage under
	 * seccomp) is not cleared due to an event that would happen
	 * before the exit stage, eg. PTRACE_EVENT_EXEC for the exit
	 * stage of execve(2).  */
	sysexit_necessary = tracee->sysexit_pending
				|| tracee->chain.syscalls != NULL
				|| tracee->restore_original_regs_after_seccomp_event;
	/* Don't overwrite restart_how if it is explicitly set
	 * elsewhere, i.e in the ptrace emulation when single
	 * stepping.  */
	if (tracee->restart_how == 0) {
		if (tracee->seccomp == ENABLED && !sysexit_necessary)
			tracee->restart_how = PTRACE_CONT;
		else
			tracee->restart_how = PTRACE_SYSCALL;
	}

	/* Not a signal-stop by default.  */
	signal = 0;

	if (WIFEXITED(tracee_status)) {
		last_exit_status = WEXITSTATUS(tracee_status);
		VERBOSE(tracee, 1,
			"vpid %" PRIu64 ": exited with status %d",
			tracee->vpid, last_exit_status);
		terminate_tracee(tracee);
	}
	else if (WIFSIGNALED(tracee_status)) {
		check_architecture(tracee);
		VERBOSE(tracee, (int) (tracee->vpid != 1),
			"vpid %" PRIu64 ": terminated with signal %d",
			tracee->vpid, WTERMSIG(tracee_status));

		/* PRoot exits with the status of the last tracee that
		 * exited, so the death of the program it was asked to
		 * run -- the first tracee -- by a signal was left out:
		 * PRoot exited with 0 after a crash, as Android's crash
		 * handler runs in children that exit first, or with 255
		 * when no tracee exited.  It is reported the way shells
		 * do now, unless PRoot sent this signal itself, to every
		 * tracee, when it received a fatal one.  The deaths of
		 * the other tracees are left out still: "kill $!" of a
		 * job doesn't make a shell script fail.  */
		if (tracee->vpid == 1 && !were_all_tracees_killed())
			last_exit_status = 128 + WTERMSIG(tracee_status);

		terminate_tracee(tracee);
	}
	else if (WIFSTOPPED(tracee_status)) {
		/* Don't use WSTOPSIG() to extract the signal
		 * since it clears the PTRACE_EVENT_* bits. */
		signal = (tracee_status & 0xfff00) >> 8;

		switch (signal) {
			static bool deliver_sigtrap = false;

		case SIGTRAP: {
			const unsigned long default_ptrace_options = (
				PTRACE_O_TRACESYSGOOD	|
				PTRACE_O_TRACEFORK	|
				PTRACE_O_TRACEVFORK	|
				PTRACE_O_TRACEVFORKDONE	|
				PTRACE_O_TRACEEXEC	|
				PTRACE_O_TRACECLONE	|
				PTRACE_O_TRACEEXIT);
			unsigned long ptrace_options =
				default_ptrace_options | PTRACE_O_TRACESECCOMP;

			/* Distinguish some events from others and
			 * automatically trace each new process with
			 * the same options.
			 *
			 * Note that only the first bare SIGTRAP is
			 * related to the tracing loop, others SIGTRAP
			 * carry tracing information because of
			 * TRACE*FORK/CLONE/EXEC.  */
			if (deliver_sigtrap)
				break;  /* Deliver this signal as-is.  */

			deliver_sigtrap = true;

			/* Try to enable seccomp mode 2...  */
			status = ptrace(PTRACE_SETOPTIONS, tracee->pid, NULL,
					ptrace_options);
			if (status < 0) {
				/* ... otherwise use default options only.  */
				ptrace_options = default_ptrace_options;
				status = ptrace(PTRACE_SETOPTIONS, tracee->pid, NULL,
						ptrace_options);
				if (status < 0) {
					note(tracee, ERROR, SYSTEM, "ptrace(PTRACE_SETOPTIONS)");
					exit(EXIT_FAILURE);
				}
				/* Without PTRACE_O_TRACESECCOMP, a seccomp filter
				 * installed by the tracee that returns
				 * SECCOMP_RET_TRACE would silently return -ENOSYS
				 * for filtered syscalls instead of generating a
				 * ptrace event.  Record this so the prctl handler
				 * can refuse PR_SET_SECCOMP, SECCOMP_MODE_FILTER
				 * from the tracee to keep proot's syscall
				 * interception working.  */
				seccomp_ptrace_event_supported = false;
			} else {
				/* PTRACE_SETOPTIONS succeeded, but some old
				 * Android kernels (e.g. 3.1.x nougat) silently
				 * accept unknown option bits without implementing
				 * them.  Cross-check with the kernel version:
				 * PTRACE_EVENT_SECCOMP requires Linux >= 3.5.  */
				seccomp_ptrace_event_supported =
					kernel_supports_ptrace_event_seccomp();
			}

			/* --kill-on-exit can't run when PRoot itself gets
			 * SIGKILL'ed (e.g. by Android's phantom process
			 * killer).  Orphaned tracees would survive with every
			 * filtered syscall failing with -ENOSYS, so let the
			 * kernel kill them.  Best effort: requires Linux >= 3.8,
			 * and a failure leaves the options above in effect.  */
			(void) ptrace(PTRACE_SETOPTIONS, tracee->pid, NULL,
					ptrace_options | PTRACE_O_EXITKILL);
		}
			/* Fall through. */
		case SIGTRAP | 0x80:
			signal = 0;

			/* This tracee got signaled then freed during the
			   sysenter stage but the kernel reports the sysexit
			   stage; just discard this spurious tracee/event.  */
			if (tracee->exe == NULL) {
				tracee->restart_how = PTRACE_CONT;
				return 0;
			}

			switch (tracee->seccomp) {
			case ENABLED:
				if (IS_IN_SYSENTER(tracee)) {
					/* sysenter: ensure the sysexit
					 * stage will be hit under seccomp.  */
					tracee->restart_how = PTRACE_SYSCALL;
					tracee->sysexit_pending = true;
				}
				else {
					/* sysexit: the next sysenter
					 * will be notified by seccomp.  */
					tracee->restart_how = PTRACE_CONT;
					tracee->sysexit_pending = false;
				}
				/* Fall through.  */
			case DISABLED:
				if (!tracee->seccomp_already_handled_enter)
				{
					bool was_sysenter = IS_IN_SYSENTER(tracee);

					translate_syscall(tracee);

					/* The exit of a fork-like syscall whose
					 * event didn't name the new child: its
					 * result does (see new_child()).  */
					if (!was_sysenter && tracee->pending_child)
						resolve_pending_child(tracee);

					/* In case we've changed on enter sysnum to PR_void,
					 * the outer seccomp policy may check the syscall
					 * after our change and raise SIGSYS on the avoider
					 * syscall.  Set the tracee flag so that SIGSYS is
					 * recognized as ours and swallowed, instead of being
					 * dispatched by handle_seccomp_event() as if the
					 * guest's original syscall had been blocked - that
					 * would replay sysenter side effects (e.g. the
					 * link2symlink emulation of link(2), whose second
					 * run fails with EEXIST).
					 *
					 * This must not depend on seccomp_after_ptrace_enter:
					 * that flag is only auto-detected on a
					 * PTRACE_EVENT_SECCOMP stop, which never happens on
					 * kernels lacking PTRACE_O_TRACESECCOMP even when
					 * they do evaluate seccomp after the ptrace enter
					 * stop (e.g. Samsung 3.4.x Android backports).
					 *
					 * If the avoider syscall is instead allowed to
					 * execute, a genuine sysexit stop arrives and the
					 * flag is cleared below, so a subsequent unrelated
					 * SIGSYS (delivered before any sysenter stop on old
					 * syscall-order kernels) is not wrongly swallowed.  */
					if (was_sysenter) {
						tracee->skip_next_seccomp_signal =
								(get_sysnum(tracee, CURRENT) == PR_void);
					}
					else {
						tracee->skip_next_seccomp_signal = false;
					}

					/* Redeliver signal suppressed during
					 * syscall chain once it's finished.  */
					if (tracee->chain.suppressed_signal && tracee->chain.syscalls == NULL && !tracee->restore_original_regs_after_seccomp_event) {
						signal = tracee->chain.suppressed_signal;
						tracee->chain.suppressed_signal = 0;
						VERBOSE(tracee, 6, "vpid %" PRIu64 ": redelivering suppressed signal %d", tracee->vpid, signal);
					}
				}
				else {
					VERBOSE(tracee, 6, "skipping SIGTRAP for already handled sysenter");
					assert(!IS_IN_SYSENTER(tracee));
					assert(!seccomp_after_ptrace_enter);
					tracee->seccomp_already_handled_enter = false;
					tracee->restart_how = PTRACE_SYSCALL;
				}

				/* This syscall has disabled seccomp.  */
				if (tracee->seccomp == DISABLING) {
					tracee->restart_how = PTRACE_SYSCALL;
					tracee->seccomp = DISABLED;
				}

				break;

			case DISABLING:
				/* Seccomp was disabled by the
				 * previous syscall, but its sysenter
				 * stage was already handled.  */
				tracee->seccomp = DISABLED;
				if (IS_IN_SYSENTER(tracee))
					tracee->status = 1;
				break;
			}
			break;

		case SIGTRAP | PTRACE_EVENT_SECCOMP2 << 8:
		case SIGTRAP | PTRACE_EVENT_SECCOMP << 8: {
			int flags;

			signal = 0;

			if (!seccomp_detected) {
				tracee->seccomp = ENABLED;
				seccomp_detected = true;
				seccomp_after_ptrace_enter = !IS_IN_SYSENTER(tracee);
				VERBOSE(tracee, 1, "ptrace acceleration (seccomp mode 2, %s syscall order) enabled",
						seccomp_after_ptrace_enter ? "new" : "old");
			}

			tracee->skip_next_seccomp_signal = false;

			/* If kernel triggered seccomp event after we handled
			 * syscall enter, skip this event and continue as it didn't happen */
			if (seccomp_after_ptrace_enter && !IS_IN_SYSENTER(tracee))
			{
				tracee->restart_how = tracee->last_restart_how;
				VERBOSE(tracee, 6, "skipping PTRACE_EVENT_SECCOMP for already handled sysenter");

				/* "!IS_IN_SYSENTER(tracee)" in condition above means we have pending sysexit,
				 * so requesting to not be notified about it makes no sense */
				assert(tracee->restart_how != PTRACE_CONT);
				break;
			}

			assert(IS_IN_SYSENTER(tracee));

			/* Use the common ptrace flow if seccomp was
			 * explicitely disabled for this tracee.  */
			if (tracee->seccomp != ENABLED)
				break;

			/* The kernel reports the data the filter returned
			 * for this syscall, ie. its flags, but PRoot knows
			 * them already (see remember_filtered_sysnums()),
			 * which spares a PTRACE_GETEVENTMSG request per stop:
			 * the registers are needed anyway.  Moreover this
			 * data isn't always PRoot's: some kernels (seen on
			 * aarch64 4.14.357 builds) clear the message of the
			 * last ptrace event on every ptrace request, and a
			 * filter the tracee installed returns its own data
			 * whenever it asks for SECCOMP_RET_TRACE too.  */
			status = fetch_regs(tracee);
			if (status < 0)
				break;
			tracee->regs_fetched_at_stop = true;

			flags = filtered_sysnum_flags(get_sysnum(tracee, CURRENT));

			/* Use the common ptrace flow when
			 * sysexit has to be handled.  */
			if ((flags & FILTER_SYSEXIT) != 0 || sysexit_necessary) {
				if (seccomp_after_ptrace_enter) {
					tracee->restart_how = PTRACE_SYSCALL;
					translate_syscall(tracee);
				}
				tracee->restart_how = PTRACE_SYSCALL;
				break;
			}

			/* Otherwise, handle the sysenter
			 * stage right now.  */
			tracee->restart_how = PTRACE_CONT;
			translate_syscall(tracee);

			/* Sysenter handler may have requested sysexit
			 * interception by setting sysexit_pending.  */
			if (tracee->sysexit_pending)
				tracee->restart_how = PTRACE_SYSCALL;

			/* This syscall has disabled seccomp, so move
			 * the ptrace flow back to the common path to
			 * ensure its sysexit will be handled.  */
			if (tracee->seccomp == DISABLING)
				tracee->restart_how = PTRACE_SYSCALL;

			/* On kernels which evaluate seccomp before the
			 * ptrace sysenter stop, that stop is still to
			 * come for this very syscall: PTRACE_SYSCALL
			 * reports it and it has to be ignored since its
			 * work was just done here.  The kernel skips it
			 * along with the syscall itself when the enter
			 * stage voided the syscall into a number it
			 * cancels though; the next stop is then the
			 * sysexit one, which must not be swallowed in
			 * its place.  */
			if (!seccomp_after_ptrace_enter && tracee->restart_how == PTRACE_SYSCALL
			    && !tracee->voided_syscall_cancelled)
				tracee->seccomp_already_handled_enter = true;
			break;
		}

		case SIGTRAP | PTRACE_EVENT_VFORK << 8:
			signal = 0;
			(void) new_child(tracee, CLONE_VFORK);
			break;

		case SIGTRAP | PTRACE_EVENT_FORK  << 8:
		case SIGTRAP | PTRACE_EVENT_CLONE << 8:
			signal = 0;
			(void) new_child(tracee, 0);
			break;

		case SIGTRAP | PTRACE_EVENT_VFORK_DONE << 8:
		case SIGTRAP | PTRACE_EVENT_EXEC  << 8:
		case SIGTRAP | PTRACE_EVENT_EXIT  << 8:
			signal = 0;
			if (tracee->last_restart_how) {
				tracee->restart_how = tracee->last_restart_how;
			}
			break;

		case SIGSTOP:
			/* Stop this tracee until PRoot has received
			 * the EVENT_*FORK|CLONE notification.  */
			if (tracee->exe == NULL) {
				tracee->sigstop = SIGSTOP_PENDING;
				signal = -1;

				/* Unless that notification came without
				 * the child's PID and its parent can't go
				 * on before the child has run (see
				 * new_child()).  */
				adopt_held_children();
			}

			/* For each tracee, the first SIGSTOP
			 * is only used to notify the tracer.  */
			if (tracee->sigstop == SIGSTOP_IGNORED) {
				tracee->sigstop = SIGSTOP_ALLOWED;
				signal = 0;
			}
			break;

		case SIGSYS: {
			siginfo_t siginfo = {};
			ptrace(PTRACE_GETSIGINFO, tracee->pid, NULL, &siginfo);
			if (siginfo.si_code == SYS_SECCOMP) {
				/* A filter that raises SIGSYS cancels the syscall
				 * (SECCOMP_RET_TRAP skips it), so the sysenter stop
				 * that otherwise follows a PTRACE_EVENT_SECCOMP stop
				 * on kernels which evaluate seccomp first is never
				 * reported: stop waiting for it, else the sysexit
				 * stop gets swallowed in its place.  */
				tracee->seccomp_already_handled_enter = false;

				/* Signal cannot happen when we're inside syscall,
				 * tracee would have to exit from syscall first.
				 * Execute exit handler now if seccomp triggered sysexit skip.  */
				if (!IS_IN_SYSENTER(tracee)) {
					VERBOSE(tracee, 1, "Handling syscall exit from SIGSYS");
					translate_syscall(tracee);
					/* The synthesized sysexit above runs the regular
					 * sysexit handlers; for fully-emulated calls (e.g.
					 * setresgid) those poke SYSARG_RESULT.  On ARM/ARM64
					 * SYSARG_RESULT and SYSARG_1 are the same register, so
					 * the blocked syscall's first argument is now clobbered
					 * with the faked result.  Tell handle_seccomp_event to
					 * restore it from the entry snapshot.  */
					tracee->restore_sysarg1_after_sigsys = true;
				}

				/* A SIGSYS on the avoider syscall can only be the
				 * outer seccomp policy trapping a syscall PRoot
				 * itself voided at sysenter (e.g. the link2symlink
				 * emulation of link(2), or a failed path
				 * translation).  Its result was already faked, so
				 * the signal must be swallowed no matter which
				 * syscall order was detected: dispatching it via
				 * handle_seccomp_event() would replay the original
				 * syscall's sysenter side effects (dpkg's
				 * "status-old: File exists") or clobber the faked
				 * result with -ENOSYS.  Do not gate this on
				 * seccomp_after_ptrace_enter: that flag stays false
				 * on kernels lacking PTRACE_O_TRACESECCOMP (e.g.
				 * Samsung 3.4.x Android backports) even when they
				 * do evaluate seccomp after the ptrace enter stop.  */
				if (tracee->skip_next_seccomp_signal || siginfo.si_syscall == (int) SYSCALL_AVOIDER) {
					VERBOSE(tracee, 4, "suppressed SIGSYS after void syscall");
					tracee->skip_next_seccomp_signal = false;
					tracee->restore_sysarg1_after_sigsys = false;
					signal = 0;
				} else {
					signal = handle_seccomp_event(tracee);
				}
			} else {
				VERBOSE(tracee, 1, "non-seccomp SIGSYS");
			}
			break;
		}

		default:
			/* Deliver this signal as-is,
			 * unless we're chaining syscall.  */
			if (tracee->chain.syscalls != NULL || tracee->restore_original_regs_after_seccomp_event) {
				VERBOSE(tracee, 5,
						"vpid %" PRIu64 ": suppressing signal during chain signal=%d, prev suppressed_signal=%d",
						tracee->vpid, signal, tracee->chain.suppressed_signal);
				tracee->chain.suppressed_signal = signal;
				signal = 0;
			}
			break;
		}
	}

	/* Clear the pending event, if any.  */
	tracee->as_ptracee.event4.proot.pending = false;

	return signal;
}

/**
 * Returns true if on current system SIGTRAP|0x80
 * for syscall enter is reported before SIGSYS
 * when syscall is being blocked by seccomp
 */
bool seccomp_event_happens_after_enter_sigtrap()
{
	return !seccomp_after_ptrace_enter;
}

/**
 * Return true if PTRACE_O_TRACESECCOMP is supported by the kernel,
 * i.e. the kernel will generate PTRACE_EVENT_SECCOMP stops instead of
 * silently returning -ENOSYS when a seccomp filter returns
 * SECCOMP_RET_TRACE.  When this returns false, the prctl handler
 * blocks tracee attempts to install SECCOMP_MODE_FILTER so that
 * proot's PTRACE_SYSCALL interception path remains functional.
 */
bool seccomp_ptrace_event_is_supported()
{
	return seccomp_ptrace_event_supported;
}

/**
 * Restart the given @tracee with the specified @signal.  This
 * function returns false if the tracee was not restarted (error or
 * put in the "waiting for ptracee" state), otherwise true.
 */
bool restart_tracee(Tracee *tracee, int signal)
{
	int status;

	/* Put in the "stopped"/"waiting for ptracee" state?.  */
	if (tracee->as_ptracer.wait_pid != 0 || signal == -1)
		return false;

	/* Restart the tracee and stop it at the next instruction, or
	 * at the next entry or exit of a system call. */
	assert(tracee->restart_how != 0);
	status = ptrace(tracee->restart_how, tracee->pid, NULL, signal);
	if (status < 0)
		return false; /* The process likely died in a syscall.  */

	tracee->last_restart_how = tracee->restart_how;
	tracee->restart_how = 0;
	tracee->running = true;
	tracee->regs_fetched_at_stop = false;

	return true;
}
