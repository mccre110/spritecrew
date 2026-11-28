#!/usr/bin/env python3
"""Run a command in a pseudo-terminal for local and Docker mode terminals.

usage: pty-helper.py COLS ROWS cmd [args...]
stdin -> terminal input, terminal output -> stdout.
fd 3 carries resize requests, one "COLS ROWS" per line.
"""
import fcntl, os, pty, select, signal, struct, sys, termios

cols, rows, cmd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
pid, master = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)

def set_size(c, r):
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))

set_size(cols, rows)
watch, ctl_buf = [0, master, 3], b""
try:
    while True:
        ready, _, _ = select.select(watch, [], [])
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                break
            if not data:
                break
            os.write(1, data)
        if 0 in ready:
            data = os.read(0, 65536)
            if not data:
                os.kill(pid, signal.SIGHUP)
                break
            os.write(master, data)
        if 3 in ready:
            data = os.read(3, 1024)
            if not data:
                watch.remove(3)
                continue
            ctl_buf += data
            while b"\n" in ctl_buf:
                line, ctl_buf = ctl_buf.split(b"\n", 1)
                try:
                    c, r = (int(x) for x in line.split())
                    set_size(max(1, min(c, 1000)), max(1, min(r, 500)))
                    os.kill(pid, signal.SIGWINCH)
                except (ValueError, ProcessLookupError):
                    pass
finally:
    try:
        _, status = os.waitpid(pid, 0)
        sys.exit(os.waitstatus_to_exitcode(status))
    except ChildProcessError:
        sys.exit(0)
