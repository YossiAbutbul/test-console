"""Line-oriented SCPI over a raw TCP socket.

The FSC3 is reached over LAN, not VISA: its USB port enumerates as CDC class
02/02 with protocol 0xFF and no Union descriptor, so Windows binds the generic
usbser.sys, which cannot drive it (CreateFile succeeds, SetCommState fails with
ERROR_GEN_FAILURE). USB needs the R&S driver that ships with InstrumentView;
LAN avoids the problem entirely.
"""

import socket
import threading


class Scpi:
    def __init__(self, host: str, port: int = 5555, timeout: float = 6.0) -> None:
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.buf = b""
        self.lock = threading.Lock()
        self.host, self.port = host, port

    def write(self, cmd: str) -> None:
        with self.lock:
            self.sock.sendall(cmd.encode() + b"\n")

    def query(self, cmd: str, timeout: float = 6.0) -> str:
        with self.lock:
            self.sock.settimeout(timeout)
            self.sock.sendall(cmd.encode() + b"\n")
            while b"\n" not in self.buf:
                chunk = self.sock.recv(262144)
                if not chunk:
                    raise ConnectionError("instrument closed the connection")
                self.buf += chunk
            line, _, self.buf = self.buf.partition(b"\n")
            return line.decode("latin-1").strip()

    def _fill(self, n: int) -> None:
        """Receive until the buffer holds at least `n` bytes. Lock held."""
        while len(self.buf) < n:
            chunk = self.sock.recv(262144)
            if not chunk:
                raise ConnectionError("instrument closed the connection")
            self.buf += chunk

    def query_block(self, cmd: str, timeout: float = 6.0) -> str | bytes:
        """A query whose answer may be an IEEE 488.2 definite-length block.

        TRAC:DATA? comes back as ASCII text or, with the analyzer's data
        format set to REAL, as `#<n><length><bytes>` -- measured on the FSC3
        (`#42524` + 631 float32s). Binary data holds newline bytes, so reading
        it as a line stopped part-way and left the rest in the buffer, where
        it answered every later query on the session. The block is read by its
        stated length instead, then its terminator dropped.

        Returns the text line (str) or the block's payload (bytes).
        """
        with self.lock:
            self.sock.settimeout(timeout)
            self.sock.sendall(cmd.encode() + b"\n")
            self._fill(1)
            if self.buf[:1] != b"#":
                while b"\n" not in self.buf:
                    self._fill(len(self.buf) + 1)
                line, _, self.buf = self.buf.partition(b"\n")
                return line.decode("latin-1").strip()
            self._fill(2)
            digits = int(chr(self.buf[1]))
            if digits == 0:
                raise ValueError("indefinite-length block: not supported")
            self._fill(2 + digits)
            length = int(self.buf[2:2 + digits])
            end = 2 + digits + length
            self._fill(end + 1)
            payload, self.buf = self.buf[2 + digits:end], self.buf[end:]
            # The terminator: LF, or CR LF.
            if self.buf[:1] == b"\r":
                self._fill(2)
                self.buf = self.buf[1:]
            if self.buf[:1] == b"\n":
                self.buf = self.buf[1:]
            return payload

    def error(self) -> str | None:
        """Return an error string, or None when the error queue is clean."""
        e = self.query("SYST:ERR?")
        return None if e.startswith("0,") else e

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass
