; Inno Setup script for the full rig installer.
;
; Built by scripts\build-installer.ps1, which is the supported way in: it
; builds dist\TestConsole-Rig\ first and passes the version from VERSION. By
; hand: ISCC /DAppVersion=x.y.z packaging\installer\TestConsole.iss
;
; What it does on the target PC, in order:
;   1. copies the frozen rig bundle (app, Python, instrument wrappers, DLLs)
;      into Program Files -- no Python, Node, Git or venv needed there;
;   2. runs the Keysight IO Libraries installer, if one was staged and the
;      suite is not already there;
;   3. adds each staged driver package (FTDI, Arcus) to the driver store with
;      pnputil and binds it to any matching device already plugged in;
;   4. ends on a page of the hardware steps no installer can do for you.
;
; Drivers are whatever scripts\stage-drivers.ps1 put under packaging\drivers\.
; Anything not staged is left out at compile time, not failed at run time, so
; an installer built on a PC without, say, the Arcus driver still builds.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

#define Root     AddBackslash(SourcePath) + "..\.."
#define AppDir   Root + "\dist\TestConsole-Rig"
#define Drivers  Root + "\packaging\drivers"

#if !FileExists(AppDir + "\TestConsole.exe")
  #error dist\TestConsole-Rig\TestConsole.exe is missing. Run scripts\build-app.ps1 -Rig first.
#endif

; /DAppOnly builds the update installer the app downloads from GitHub
; Releases (backend/update.py): the same app, no drivers. It is published, and
; the drivers are vendor files that are not ours to publish; an update also has
; no business re-binding drivers on a working rig.
#ifdef AppOnly
  #define HaveFtdi      0
  #define HaveArcus     0
  #define HaveKeysight  0
  #define OutName       "TestConsole-Update-" + AppVersion
#else
  #define HaveFtdi      DirExists(Drivers + "\ftdi")
  #define HaveArcus     DirExists(Drivers + "\arcus")
  #define HaveKeysight  FileExists(Drivers + "\keysight\IOLibrariesSuite-setup.exe")
  #define OutName       "TestConsole-Setup-" + AppVersion
#endif

[Setup]
; Fixed for the life of the product: it is how a later installer recognises an
; earlier install to upgrade in place rather than installing alongside it.
AppId={{B980A239-2333-4844-A99C-E8748E1EF485}
AppName=Test Console
AppVersion={#AppVersion}
AppVerName=Test Console {#AppVersion}
AppPublisher=Test Console
DefaultDirName={autopf}\Test Console
DefaultGroupName=Test Console
DisableProgramGroupPage=yes
; Admin because of the drivers. The app itself writes only to
; %LOCALAPPDATA%\TestConsole (backend/paths.py), never to its install folder.
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#Root}\dist\installer
OutputBaseFilename={#OutName}
SetupIconFile={#Root}\frontend\public\favicon.ico
UninstallDisplayIcon={app}\TestConsole.exe
UninstallDisplayName=Test Console
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
#if HaveKeysight
Name: drv_keysight; Description: "Keysight IO Libraries Suite (VISA; spectrum, network and DC analysers)"; GroupDescription: "Drivers:"; Check: not KeysightInstalled
#endif
#if HaveFtdi
Name: drv_ftdi; Description: "FTDI USB-serial driver (RF switch)"; GroupDescription: "Drivers:"
#endif
#if HaveArcus
Name: drv_arcus; Description: "Arcus Performax USB driver (trombone motor)"; GroupDescription: "Drivers:"
#endif

[Files]
Source: "{#AppDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; Drivers are kept under {app} rather than {tmp} so a driver can be re-added
; later by hand (pnputil /add-driver ... /install) without the installer.
#if HaveFtdi
Source: "{#Drivers}\ftdi\*"; DestDir: "{app}\drivers\ftdi"; Flags: ignoreversion recursesubdirs createallsubdirs; Tasks: drv_ftdi
#endif
#if HaveArcus
Source: "{#Drivers}\arcus\*"; DestDir: "{app}\drivers\arcus"; Flags: ignoreversion recursesubdirs createallsubdirs; Tasks: drv_arcus
#endif
#if HaveKeysight
; {tmp}, unlike the drivers: it is large and never needed again once run.
Source: "{#Drivers}\keysight\IOLibrariesSuite-setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Tasks: drv_keysight
#endif

[Icons]
Name: "{autoprograms}\Test Console"; Filename: "{app}\TestConsole.exe"
Name: "{autodesktop}\Test Console"; Filename: "{app}\TestConsole.exe"; Tasks: desktopicon

[Run]
#if HaveKeysight
; Interactive on purpose. Keysight's installer has its own choices (which VISA
; is primary, side-by-side with NI) that belong to whoever is setting up the
; PC, and its unattended switches change between releases.
Filename: "{tmp}\IOLibrariesSuite-setup.exe"; StatusMsg: "Waiting for the Keysight IO Libraries Suite installer..."; Flags: waituntilterminated; Tasks: drv_keysight
#endif
Filename: "https://www.keysight.com/find/iosuite"; Description: "Open the Keysight IO Libraries Suite download page"; Flags: shellexec postinstall skipifsilent nowait; Check: not KeysightInstalled
Filename: "{app}\TestConsole.exe"; Description: "Start Test Console now"; Flags: postinstall skipifsilent nowait unchecked
; An in-app update (/UPDATE=1, from backend/update.py) closed the app to get
; here, so this reopens it. As the original user: the installer runs elevated,
; and the app must not.
Filename: "{app}\TestConsole.exe"; Flags: nowait runasoriginaluser; Check: IsUpdate

; Uninstalling removes the app only. The drivers and the Keysight suite stay:
; other software on the PC may rely on them, and pulling a bound driver out
; from under a device is not something an uninstaller should do unasked. The
; operator's own data in %LOCALAPPDATA%\TestConsole stays too.

[Code]
var
  DriverReport: String;
  RestartNeeded: Boolean;
  NextStepsPage: TOutputMsgMemoWizardPage;

function IsUpdate: Boolean;
begin
  Result := ExpandConstant('{param:UPDATE|0}') = '1';
end;

function KeysightInstalled: Boolean;
begin
  // The suite's own folder rather than visa32.dll: visa32.dll is the shared
  // IVI shim and is also put there by NI-VISA, which cannot drive the
  // N6705B's Keysight USBTMC driver.
  Result := DirExists(ExpandConstant('{commonpf64}\Keysight\IO Libraries Suite')) or
            DirExists(ExpandConstant('{commonpf32}\Keysight\IO Libraries Suite'));
end;

procedure Report(const Line: String);
begin
  DriverReport := DriverReport + '  ' + Line + #13#10;
end;

procedure AddDriver(const Name, Dir: String);
var
  Code: Integer;
begin
  WizardForm.StatusLabel.Caption := 'Installing the ' + Name + ' driver...';
  // /subdirs because each vendor group holds one folder per INF (FTDI ships
  // two packages: the USB bus driver and the COM port on top of it).
  // /install also binds the driver to a matching device that is plugged in
  // now; one plugged in later picks it up from the driver store.
  if not Exec(ExpandConstant('{sys}\pnputil.exe'),
              '/add-driver "' + Dir + '\*.inf" /subdirs /install',
              '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Report(Name + ': could not run pnputil (' + SysErrorMessage(Code) + ').')
  else if Code = 0 then
    Report(Name + ': installed.')
  else if Code = 3010 then
  begin
    RestartNeeded := True;
    Report(Name + ': installed; Windows needs a restart to finish.');
  end
  else if Code = 259 then
    // ERROR_NO_MORE_ITEMS: the package is in the driver store but no device
    // was updated -- the device is not plugged in, or already had it.
    Report(Name + ': added. It binds when the device is plugged in.')
  else
    Report(Name + ': pnputil exit code ' + IntToStr(Code) + '. Check Device Manager.');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
#if HaveFtdi
    if WizardIsTaskSelected('drv_ftdi') then
      AddDriver('FTDI (RF switch)', ExpandConstant('{app}\drivers\ftdi'));
#endif
#if HaveArcus
    if WizardIsTaskSelected('drv_arcus') then
      AddDriver('Arcus Performax (trombone motor)', ExpandConstant('{app}\drivers\arcus'));
#endif
  end;
end;

function NeedRestart: Boolean;
begin
  Result := RestartNeeded;
end;

procedure InitializeWizard;
begin
  NextStepsPage := CreateOutputMsgMemoPage(wpInstalling,
    'Next steps', 'What to check before the first run.', '', '');
end;

procedure CurPageChanged(CurPageID: Integer);
var
  S: String;
begin
  if CurPageID <> NextStepsPage.ID then
    Exit;

  if DriverReport <> '' then
    S := S + 'Drivers' + #13#10 + DriverReport + #13#10;

  if KeysightInstalled then
    S := S + 'Keysight IO Libraries Suite: installed.' + #13#10#13#10
  else
    S := S + 'Keysight IO Libraries Suite is NOT installed.' + #13#10 +
         '  The spectrum, network and DC analysers need it. Download it from' + #13#10 +
         '  https://www.keysight.com/find/iosuite and run it as administrator.' + #13#10#13#10;

  // These are facts about the hardware, not about this PC, which is why no
  // installer can do them. Each one cost a debugging session to learn.
  S := S +
    'Hardware' + #13#10 +
    '  N6705B DC analyser: plug its USB cable in FIRST, then power-cycle the' + #13#10 +
    '    analyser. It only enumerates at boot; hot-plugging shows nothing.' + #13#10 +
    '  Trombone motor: unplug and replug its USB cable once, so it binds to' + #13#10 +
    '    the Arcus driver. Device Manager should show "Arcus-USB" with no' + #13#10 +
    '    warning sign (a Code 28 means the driver is missing).' + #13#10 +
    '  FSC3 spectrum analyser: connect its LAN port straight to this PC.' + #13#10 +
    '  RF switch: should appear as a COM port under Ports in Device Manager.' + #13#10 +
    '  DUT: needs Bluetooth on this PC; no driver.' + #13#10#13#10 +
    'Start Test Console from the Start menu. A console window opens and the' + #13#10 +
    'browser opens on the app; closing that window stops it.';

  NextStepsPage.RichEditViewer.Text := S;
end;
