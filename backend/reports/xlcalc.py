"""A small Excel formula evaluator, for the ATP template (atp.py).

The template judges everything with formulas: a reading's row result, each
sheet's summary, the Overview's at-a-glance table. Excel recalculates them on
open, but the Reports page draws the workbook in FortuneSheet, whose engine
recalculates only the sheet in front and in cell order -- a summary above its
rows, or the Overview reading the test sheets, came out blank or stale. So the
values are worked out here, once, and the page and the exported file (as each
formula's cached value) show the same thing.

Not a general engine: the functions the template uses (FUNCTIONS) and Excel's
operators, over plain cell and range references. A function outside the set
gives #NAME?, as Excel does for one it does not know, so a template edited to
use another shows that cell as unknown rather than wrong -- add it here.
"""

from __future__ import annotations

import re
from typing import Any, Callable, Iterable, Optional

from openpyxl.formula.tokenizer import Token, Tokenizer
from openpyxl.utils.cell import range_boundaries


class XlError(str):
    """An Excel error value ("#DIV/0!"): a string that is not text."""


NAME = XlError("#NAME?")
VALUE = XlError("#VALUE!")
DIV0 = XlError("#DIV/0!")
REF = XlError("#REF!")
NA = XlError("#N/A")

Value = Any  # None (empty), float, str, bool, XlError


class Range:
    """A block of cells, as a function argument. Row-major values."""

    def __init__(self, values: list[Value]) -> None:
        self.values = values


def is_num(v: Value) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


# --- parsing ---------------------------------------------------------------

_CELL = re.compile(r"^\$?([A-Za-z]{1,3})\$?(\d+)$")


def _split_sheet(ref: str) -> tuple[Optional[str], str]:
    if "!" not in ref:
        return None, ref
    sheet, addr = ref.rsplit("!", 1)
    if sheet.startswith("'") and sheet.endswith("'"):
        sheet = sheet[1:-1].replace("''", "'")
    return sheet, addr


def _ref_node(text: str) -> tuple:
    sheet, addr = _split_sheet(text)
    addr = addr.replace("$", "")
    try:
        c1, r1, c2, r2 = range_boundaries(addr)
    except ValueError:
        return ("err", REF)
    if None in (c1, r1, c2, r2):
        return ("err", REF)  # whole rows / columns: not used by the template
    return ("ref", sheet, r1, c1, r2, c2)


class _Parser:
    """Recursive descent over openpyxl's tokens, Excel's precedence:
    comparison < & < + - < * / < ^ < unary - < %."""

    def __init__(self, formula: str) -> None:
        tok = Tokenizer(formula)
        self.t = [x for x in tok.items if x.type != Token.WSPACE]
        self.i = 0

    def peek(self) -> Optional[Token]:
        return self.t[self.i] if self.i < len(self.t) else None

    def take(self) -> Token:
        x = self.t[self.i]
        self.i += 1
        return x

    def parse(self) -> tuple:
        node = self.comparison()
        if self.peek() is not None:
            raise ValueError("trailing tokens")
        return node

    def _binary(self, ops: set[str], sub: Callable[[], tuple]) -> tuple:
        left = sub()
        while (p := self.peek()) is not None and p.type == Token.OP_IN and p.value in ops:
            op = self.take().value
            left = ("bin", op, left, sub())
        return left

    def comparison(self) -> tuple:
        return self._binary({"=", "<>", "<", ">", "<=", ">="}, self.concat)

    def concat(self) -> tuple:
        return self._binary({"&"}, self.additive)

    def additive(self) -> tuple:
        return self._binary({"+", "-"}, self.mult)

    def mult(self) -> tuple:
        return self._binary({"*", "/"}, self.power)

    def power(self) -> tuple:
        return self._binary({"^"}, self.unary)

    def unary(self) -> tuple:
        p = self.peek()
        if p is not None and p.type == Token.OP_PRE:
            op = self.take().value
            inner = self.unary()
            return ("neg", inner) if op == "-" else inner
        return self.postfix()

    def postfix(self) -> tuple:
        node = self.primary()
        p = self.peek()
        if p is not None and p.type == Token.OP_POST and p.value == "%":
            self.take()
            node = ("bin", "/", node, ("lit", 100.0))
        return node

    def primary(self) -> tuple:
        x = self.take()
        if x.type == Token.OPERAND:
            if x.subtype == Token.NUMBER:
                return ("lit", float(x.value))
            if x.subtype == Token.TEXT:
                return ("lit", x.value[1:-1].replace('""', '"'))
            if x.subtype == Token.LOGICAL:
                return ("lit", x.value.upper() == "TRUE")
            if x.subtype == Token.ERROR:
                return ("lit", XlError(x.value))
            return _ref_node(x.value)
        if x.type == Token.FUNC and x.subtype == Token.OPEN:
            name = x.value[:-1].upper()
            if name.startswith("_XLFN."):
                name = name[6:]
            args: list[tuple] = []
            p = self.peek()
            if p is not None and p.type == Token.FUNC and p.subtype == Token.CLOSE:
                self.take()
                return ("fn", name, args)
            while True:
                p = self.peek()
                # An empty argument ("IF(A1,,1)") is a blank.
                if p is not None and (p.type == Token.SEP or (p.type == Token.FUNC and p.subtype == Token.CLOSE)):
                    args.append(("lit", None))
                else:
                    args.append(self.comparison())
                s = self.take()
                if s.type == Token.FUNC and s.subtype == Token.CLOSE:
                    return ("fn", name, args)
                if s.type != Token.SEP:
                    raise ValueError("bad argument list")
        if x.type == Token.PAREN and x.subtype == Token.OPEN:
            node = self.comparison()
            self.take()
            return node
        raise ValueError(f"unexpected {x.value!r}")


# --- evaluation ------------------------------------------------------------

def _num(v: Value) -> Value:
    """A value as a number for arithmetic, or the error it is."""
    if isinstance(v, XlError):
        return v
    if v is None:
        return 0.0
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if is_num(v):
        return float(v)
    try:
        return float(str(v).strip())
    except ValueError:
        return VALUE


def _text(v: Value) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if is_num(v):
        return number_text(float(v))
    return str(v)


def number_text(n: float) -> str:
    """A number as Excel's General format writes it: up to 15 significant
    digits, no trailing zeros, no exponent for everyday sizes."""
    if n == int(n) and abs(n) < 1e15:
        return str(int(n))
    return f"{n:.15g}"


def _bool(v: Value) -> Value:
    if isinstance(v, XlError):
        return v
    if v is None:
        return False
    if isinstance(v, bool):
        return v
    if is_num(v):
        return v != 0
    t = str(v).upper()
    if t in ("TRUE", "FALSE"):
        return t == "TRUE"
    return VALUE


def _rank(v: Value) -> int:
    # Excel orders numbers < text < logicals.
    return 2 if isinstance(v, bool) else 1 if isinstance(v, str) else 0


def _compare(op: str, a: Value, b: Value) -> Value:
    if isinstance(a, XlError):
        return a
    if isinstance(b, XlError):
        return b
    # A blank compares as whatever the other side is: 0, "" or FALSE.
    if a is None:
        a = "" if isinstance(b, str) else False if isinstance(b, bool) else 0.0
    if b is None:
        b = "" if isinstance(a, str) else False if isinstance(a, bool) else 0.0
    ra, rb = _rank(a), _rank(b)
    if ra != rb:
        x, y = ra, rb
    elif isinstance(a, str):
        x, y = a.lower(), b.lower()
    else:
        x, y = a, b
    return {
        "=": x == y, "<>": x != y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y,
    }[op]


def _flat(args: Iterable[Value]) -> Iterable[tuple[Value, bool]]:
    """Each value with whether it came from a range: COUNT, MIN and the like
    take numbers typed as arguments but skip text and logicals in ranges."""
    for a in args:
        if isinstance(a, Range):
            for v in a.values:
                yield v, True
        else:
            yield a, False


def _numbers(args: list[Value]) -> Value:
    out: list[float] = []
    for v, ranged in _flat(args):
        if isinstance(v, XlError):
            return v
        if is_num(v):
            out.append(float(v))
        elif not ranged and v is not None:
            n = _num(v)
            if isinstance(n, XlError):
                return n
            out.append(n)
    return out


_CRIT = re.compile(r"^(<=|>=|<>|<|>|=)?(.*)$", re.S)


def _criterion(crit: Value) -> Callable[[Value], bool]:
    if is_num(crit) or isinstance(crit, bool):
        return lambda v: v is not None and not isinstance(v, XlError) and _compare("=", v, crit) is True
    m = _CRIT.match(_text(crit))
    op, rhs = (m.group(1) or "="), m.group(2)  # type: ignore[union-attr]
    try:
        target: Value = float(rhs)
    except ValueError:
        target = rhs
    if is_num(target):
        def num_test(v: Value) -> bool:
            if not is_num(v):
                return op == "<>"
            return _compare(op, float(v), target) is True
        return num_test
    if op == "=" and target == "":
        return lambda v: v is None or v == ""
    pattern = None
    if any(ch in str(target) for ch in "*?"):
        pattern = re.compile(
            "^" + re.escape(str(target)).replace(r"\*", ".*").replace(r"\?", ".") + "$", re.I | re.S,
        )

    def text_test(v: Value) -> bool:
        if isinstance(v, XlError) or v is None:
            return op == "<>" and target != ""
        if pattern is not None and op in ("=", "<>"):
            hit = bool(pattern.match(_text(v)))
            return hit if op == "=" else not hit
        if is_num(v) or isinstance(v, bool):
            return op == "<>"
        return _compare(op, v, target) is True
    return text_test


def _fn(name: str, args: list[Value]) -> Value:
    if name == "COUNT":
        return float(sum(1 for v, ranged in _flat(args) if is_num(v) or (
            not ranged and v is not None and not isinstance(v, (bool, XlError)) and not isinstance(_num(v), XlError)
        )))
    if name in ("MIN", "MAX", "AVERAGE", "SUM"):
        nums = _numbers(args)
        if isinstance(nums, XlError):
            return nums
        if name == "SUM":
            return float(sum(nums))
        if not nums:
            return DIV0 if name == "AVERAGE" else 0.0
        return min(nums) if name == "MIN" else max(nums) if name == "MAX" else sum(nums) / len(nums)
    if name == "COUNTIF":
        if len(args) != 2 or not isinstance(args[0], Range):
            return VALUE
        test = _criterion(args[1] if not isinstance(args[1], Range) else (args[1].values or [None])[0])
        return float(sum(1 for v in args[0].values if test(v)))
    if name == "ISNUMBER":
        return len(args) == 1 and is_num(_one(args[0]))
    if name in ("AND", "OR"):
        seen: list[bool] = []
        for v, ranged in _flat(args):
            if isinstance(v, XlError):
                return v
            if v is None or (ranged and isinstance(v, str)):
                continue
            b = _bool(v)
            if isinstance(b, XlError):
                return b
            seen.append(b)
        if not seen:
            return VALUE
        return all(seen) if name == "AND" else any(seen)
    if name == "NOT":
        if len(args) != 1:
            return VALUE
        b = _bool(_one(args[0]))
        return b if isinstance(b, XlError) else not b
    if name == "LEFT":
        text = _one(args[0]) if args else None
        if isinstance(text, XlError):
            return text
        n = _num(_one(args[1])) if len(args) > 1 else 1.0
        if isinstance(n, XlError):
            return n
        return _text(text)[: max(0, int(n))]
    if name == "ABS":
        n = _num(_one(args[0])) if args else VALUE
        return n if isinstance(n, XlError) else abs(n)
    if name == "ROUND":
        if len(args) != 2:
            return VALUE
        n, d = _num(_one(args[0])), _num(_one(args[1]))
        if isinstance(n, XlError):
            return n
        if isinstance(d, XlError):
            return d
        return round(n, int(d))
    return NAME


def _one(v: Value) -> Value:
    """A range used where one value is wanted: its first cell (Excel's
    implicit intersection, near enough for a 1x1 reference)."""
    if isinstance(v, Range):
        return v.values[0] if len(v.values) == 1 else VALUE
    return v


class Book:
    """Cells by sheet, some of them formulas ("=..."), evaluated on demand.

    `cells[sheet][(row, col)]` is a constant or a formula string; 1-based.
    """

    def __init__(self, cells: dict[str, dict[tuple[int, int], Value]]) -> None:
        self.cells = cells
        self._lower = {s.lower(): s for s in cells}
        self._cache: dict[tuple[str, int, int], Value] = {}
        self._ast: dict[str, Any] = {}
        self._busy: set[tuple[str, int, int]] = set()

    def value(self, sheet: str, row: int, col: int) -> Value:
        key = (sheet, row, col)
        if key in self._cache:
            return self._cache[key]
        raw = self.cells.get(sheet, {}).get((row, col))
        if not (isinstance(raw, str) and raw.startswith("=")):
            return raw
        if key in self._busy:
            return XlError("#CIRC!")  # a circular reference: Excel warns and shows 0
        self._busy.add(key)
        try:
            out = self._eval(self._parse(raw), sheet)
            out = _one(out)
            if out is None:
                out = 0.0  # a formula pointing at a blank shows 0
        finally:
            self._busy.discard(key)
        self._cache[key] = out
        return out

    def evaluate(self, sheet: str, formula: str) -> Value:
        """A formula that is in no cell -- a conditional format's rule -- as
        if it were in `sheet`."""
        return _one(self._eval(self._parse(formula), sheet))

    def formulas(self) -> Iterable[tuple[str, int, int]]:
        for sheet, cells in self.cells.items():
            for (r, c), raw in cells.items():
                if isinstance(raw, str) and raw.startswith("="):
                    yield sheet, r, c

    def _parse(self, formula: str) -> Any:
        if formula not in self._ast:
            try:
                self._ast[formula] = _Parser(formula).parse()
            except Exception:  # noqa: BLE001 -- unparseable: shown as a #NAME? cell, not a failed page
                self._ast[formula] = ("lit", NAME)
        return self._ast[formula]

    def _sheet(self, name: Optional[str], here: str) -> Optional[str]:
        if name is None:
            return here
        return self._lower.get(name.lower())

    def _eval(self, node: tuple, here: str) -> Value:
        kind = node[0]
        if kind == "lit":
            return node[1]
        if kind == "err":
            return node[1]
        if kind == "ref":
            _, sname, r1, c1, r2, c2 = node
            sheet = self._sheet(sname, here)
            if sheet is None:
                return REF
            if r1 == r2 and c1 == c2:
                return self.value(sheet, r1, c1)
            return Range([self.value(sheet, r, c) for r in range(r1, r2 + 1) for c in range(c1, c2 + 1)])
        if kind == "neg":
            n = _num(_one(self._eval(node[1], here)))
            return n if isinstance(n, XlError) else -n
        if kind == "bin":
            _, op, a, b = node
            x, y = _one(self._eval(a, here)), _one(self._eval(b, here))
            if op in ("=", "<>", "<", ">", "<=", ">="):
                return _compare(op, x, y)
            if op == "&":
                if isinstance(x, XlError):
                    return x
                if isinstance(y, XlError):
                    return y
                return _text(x) + _text(y)
            nx, ny = _num(x), _num(y)
            if isinstance(nx, XlError):
                return nx
            if isinstance(ny, XlError):
                return ny
            if op == "+":
                return nx + ny
            if op == "-":
                return nx - ny
            if op == "*":
                return nx * ny
            if op == "/":
                return DIV0 if ny == 0 else nx / ny
            if op == "^":
                try:
                    return float(nx ** ny)
                except (OverflowError, ZeroDivisionError, ValueError):
                    return XlError("#NUM!")
            return VALUE
        if kind == "fn":
            _, name, args = node
            if name == "IF":
                if not args or len(args) > 3:
                    return VALUE
                cond = _bool(_one(self._eval(args[0], here)))
                if isinstance(cond, XlError):
                    return cond
                if cond:
                    return self._eval(args[1], here) if len(args) > 1 else True
                return self._eval(args[2], here) if len(args) > 2 else False
            if name == "IFERROR":
                if len(args) != 2:
                    return VALUE
                v = _one(self._eval(args[0], here))
                return self._eval(args[1], here) if isinstance(v, XlError) else v
            # A reference handed to a function is a range even when it is one
            # cell: COUNTIF('Sheet'!M11, "Fail") counts in it, and COUNT(A1)
            # skips text in A1 as it would in a longer range.
            return _fn(name, [self._range(a, here) if a[0] == "ref" else self._eval(a, here) for a in args])
        return VALUE

    def _range(self, node: tuple, here: str) -> Value:
        _, sname, r1, c1, r2, c2 = node
        sheet = self._sheet(sname, here)
        if sheet is None:
            return REF
        return Range([self.value(sheet, r, c) for r in range(r1, r2 + 1) for c in range(c1, c2 + 1)])


#: For a template checker: what this evaluator knows.
FUNCTIONS = {
    "IF", "IFERROR", "COUNT", "COUNTIF", "MIN", "MAX", "AVERAGE", "SUM", "ISNUMBER", "AND", "OR",
    "NOT", "LEFT", "ABS", "ROUND",
}

