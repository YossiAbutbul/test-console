"""TRAC:DATA? as a binary block: read by its length, decoded, stream kept in step.

Measured on the FSC3: with its data format set to REAL the trace comes back
as `#42524` + 631 little-endian float32s. Read as a text line it failed to
parse, and the newline bytes inside it left the rest of the block to answer
the next queries.
"""
from __future__ import annotations

import struct

import pytest

from backend.spectrum import Analyzer
from backend.spectrum.fsc3 import decode_real32, parse_ascii_trace
from backend.spectrum.scpi import Scpi


def block(values: list[float], order: str = "<", term: bytes = b"\n") -> bytes:
    payload = struct.pack(f"{order}{len(values)}f", *values)
    n = str(len(payload)).encode()
    return b"#" + str(len(n)).encode() + n + payload + term


class FakeSock:
    """Hands back the scripted bytes a few at a time, as TCP may."""

    def __init__(self, data: bytes, chunk: int = 7) -> None:
        self.data = data
        self.chunk = chunk
        self.sent: list[bytes] = []

    def settimeout(self, t: float) -> None:
        pass

    def sendall(self, b: bytes) -> None:
        self.sent.append(b)

    def recv(self, n: int) -> bytes:
        out, self.data = self.data[:min(n, self.chunk)], self.data[min(n, self.chunk):]
        return out

    def close(self) -> None:
        pass


def scpi_over(data: bytes, chunk: int = 7) -> Scpi:
    s = Scpi.__new__(Scpi)
    import threading
    s.sock = FakeSock(data, chunk)
    s.buf = b""
    s.lock = threading.Lock()
    s.host, s.port = "fake", 0
    return s


# A level whose float32 holds a 0x0A byte: the case that desynced the link.
WITH_LF = struct.unpack("<f", b"\x0a\x00\x8c\xc2")[0]


@pytest.mark.parametrize("term", [b"\n", b"\r\n"])
def test_a_block_is_read_by_its_length_and_the_next_reply_is_its_own(term):
    vals = [-64.4, WITH_LF, -10.0, -90.25]
    s = scpi_over(block(vals, term=term) + b"914812500\n")
    raw = s.query_block("TRAC:DATA? TRACE1")
    assert isinstance(raw, bytes)
    assert decode_real32(raw) == pytest.approx(vals, abs=1e-4)
    assert s.query("FREQ:STAR?") == "914812500"


def test_an_ascii_reply_still_reads_as_text():
    s = scpi_over(b"-80.1,-60.25,-40.5\n1\n")
    assert s.query_block("TRAC:DATA? TRACE1") == "-80.1,-60.25,-40.5"
    assert s.query("x?") == "1"


def test_big_endian_is_tried_when_little_endian_is_nonsense():
    vals = [-64.4, -10.0, -90.25]
    assert decode_real32(struct.pack(">3f", *vals)) == pytest.approx(vals, abs=1e-4)


def test_bad_traces_say_so():
    with pytest.raises(ValueError, match="whole 32-bit"):
        decode_real32(b"\x00\x00\x00")
    with pytest.raises(ValueError, match="unreadable trace"):
        parse_ascii_trace("#4252\x00\x01")


class BlockLink:
    """The analyzer over a link that has block reads, answering in REAL,32."""

    def __init__(self, host: str = "", port: int = 0) -> None:
        self.values = [-90.0, -10.5, -90.0]

    def write(self, cmd: str) -> None:
        pass

    def query_block(self, cmd: str, timeout: float = 6.0):
        assert cmd == "TRAC:DATA? TRACE1"
        return struct.pack(f"<{len(self.values)}f", *self.values)

    def query(self, cmd: str, timeout: float = 6.0) -> str:
        return {"FREQ:STAR?": "914812500", "FREQ:STOP?": "915187500"}.get(cmd, "0")

    def error(self):
        return None

    def close(self) -> None:
        pass


def test_the_analyzer_decodes_a_binary_trace():
    an = Analyzer("fake", 0, link=BlockLink)
    an.s = BlockLink()
    values, start, stop = an.trace()
    assert values == pytest.approx([-90.0, -10.5, -90.0])
    assert (start, stop) == (914812500.0, 915187500.0)
