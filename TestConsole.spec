# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller recipe for the desktop bundles.

Two flavours, picked by an argument after `--`:

  pyinstaller TestConsole.spec                -> dist/TestConsole/      DUT-only
  pyinstaller TestConsole.spec -- --rig       -> dist/TestConsole-Rig/  everything

Built by scripts/build-app.ps1, which is the supported way in: it makes the
matching build venv first (requirements-desktop.txt for DUT-only, the full
requirements.txt for the rig) and this file assumes that venv. Running the
DUT-only flavour from the rig venv would produce a bundle carrying pyvisa and
the vendor wrappers, which would then report instrument support it cannot
deliver; the excludes below are the backstop for that.

The flavour is an argument rather than inferred from what the venv can import
because the two mistakes it guards against are opposite: a DUT-only build that
picked up pyvisa, and a rig build that silently lost it. Only an explicit
statement of intent lets the build script check for both.

One-folder, not one-file. One-file unpacks itself into a temp directory on
every launch, which costs several seconds of apparent hang before the browser
opens and leaves nowhere stable for the app to write.
"""

import argparse
from pathlib import Path

from PyInstaller.utils.hooks import (
    collect_dynamic_libs,
    collect_submodules,
    copy_metadata,
)

_parser = argparse.ArgumentParser()
_parser.add_argument("--rig", action="store_true")
RIG = _parser.parse_args().rig

SPECPATH = Path(SPECPATH)  # noqa: F821  (injected by PyInstaller)

# The built SPA, shipped as data. Built by the same script just before this
# runs -- a stale dist here is the one failure mode that produces a bundle
# which starts fine and serves last week's UI.
FRONTEND_DIST = SPECPATH / "frontend" / "dist"
if not (FRONTEND_DIST / "index.html").is_file():
    raise SystemExit(
        "frontend/dist/index.html is missing -- run `npm run build` in "
        "frontend/, or use scripts/build-app.ps1 which does it for you."
    )

hiddenimports = [
    # The routers are reached through backend.api's re-exports, which the
    # analyser does follow -- but a route module that is only ever imported
    # dynamically would be missed, and missing one shows up as a 404 on one
    # endpoint rather than as a build error. Cheap insurance.
    *collect_submodules("backend"),
    # bleak picks its backend at runtime from the platform, so the analyser
    # sees no import to follow and the bundle would raise ImportError on the
    # first scan -- the one call every user of this build makes first.
    *collect_submodules("bleak.backends.winrt"),
    # Same story for uvicorn: the protocol and lifespan implementations are
    # resolved from config strings.
    *collect_submodules("uvicorn.protocols"),
    *collect_submodules("uvicorn.lifespan"),
    *collect_submodules("uvicorn.loops"),
]

datas = [(str(FRONTEND_DIST), "frontend/dist")]
binaries = []

#: Never imported by this app; PyInstaller otherwise drags them in through
#: optional imports in the stdlib and third-party packages.
excludes = ["tkinter", "matplotlib", "PIL", "pytest"]

if RIG:
    # Every vendor import in the backend is deferred to call time so the
    # DUT-only build can leave them out. The analyser does follow imports
    # inside functions, but pyvisa resolves its backends by name at runtime
    # ("@py" -> pyvisa_py) and pyserial does the same for list_ports, so the
    # whole of each package is pulled in rather than trusting the graph. A
    # module missed here surfaces as a 501 on one instrument at connect time,
    # long after the build said it was fine.
    for pkg in (
        "pyvisa", "pyvisa_py", "serial",
        "power_sensor", "dc_power_analyzer", "network_analyzer",
        "dmx_j_sa", "clr_loader",
    ):
        hiddenimports += collect_submodules(pkg)
    hiddenimports += ["clr"]
    # pyvisa reads its own version, and pyvisa_py's, through importlib.metadata
    # when it lists backends; without the dist-info the lookup raises.
    datas += copy_metadata("pyvisa") + copy_metadata("pyvisa_py")
    # dmx_j_sa finds PerformaxCom.dll next to its own __file__, under dlls/.
    # collect_dynamic_libs keeps that relative layout inside the bundle.
    binaries += collect_dynamic_libs("dmx_j_sa")
    # backend/hw/dll_setup.py registers this tree relative to its own
    # __file__ -- which, frozen, is _internal/backend/hw/ -- so the DLLs have
    # to land at the same relative path. The Mini-Circuits sensor DLL is only
    # here; there is no other copy for the bundle to fall back on.
    datas.append((str(SPECPATH / "backend" / "hw" / "dlls"), "backend/hw/dlls"))
else:
    # Belt and braces. The build venv should not contain any of these, so none
    # of them should be found -- but an exclude costs nothing and a rig venv
    # used by mistake would otherwise silently produce a bundle claiming
    # instrument support. See backend/capabilities.py for what that drives.
    excludes += [
        "pyvisa", "pyvisa_py", "rf_instruments", "power_sensor",
        "dc_power_analyzer", "network_analyzer", "signal_generator",
        "dmx_j_sa", "clr", "pythonnet", "numpy", "serial",
    ]

a = Analysis(  # noqa: F821
    ["backend/desktop.py"],
    pathex=[str(SPECPATH)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
)

pyz = PYZ(a.pure)  # noqa: F821

exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    # The same exe name in both flavours: the shortcut, the README and the
    # operator's habit all say TestConsole.exe. Only the folder differs.
    name="TestConsole",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    # Console, not windowed: this window is the app's only visible sign of
    # life and its stop button. Closing it stops the server gracefully, which
    # is what lets main.py's lifespan hook drop the BLE link on the way out.
    console=True,
    icon=str(SPECPATH / "frontend" / "public" / "favicon.ico")
    if (SPECPATH / "frontend" / "public" / "favicon.ico").is_file()
    else None,
)

coll = COLLECT(  # noqa: F821
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="TestConsole-Rig" if RIG else "TestConsole",
)
