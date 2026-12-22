; Zod Agent — Windows installer (Inno Setup 6).
;
; Build:  buildScripts/platform/win.mjs does it for you:  bun run build:win
;   iscc /DAppVersion=2.4.7 /DSourceDir="<the full app folder>" installer\windows\zod-setup.iss
;
; What it installs: the SAME app folder Electrobun's own updater maintains, in the place its updater looks:
;   %LOCALAPPDATA%\dev.zodagent.app\stable\app      (bin\launcher.exe, Resources\app, Resources\version.json, ...)
; so the app finds its new versions by itself and swaps itself in place, no admin rights needed. The uninstaller lives beside that folder
; (not inside it: an update replaces the whole app folder). Your vaults and settings are in %USERPROFILE%\.zodagent and are only
; deleted if you say so when uninstalling.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\..\.build-cache\win-app\ZodAgent"
#endif

#define AppId "dev.zodagent.app"

[Setup]
AppId={{6F1D2B5E-7C0B-4A38-9F51-5A0D00A1E001}
AppName=Zod Agent
AppVersion={#AppVersion}
AppVerName=Zod Agent {#AppVersion}
AppPublisher=Zod Agent
AppPublisherURL=https://zodagent.dev
AppSupportURL=https://github.com/zodagent/zod-releases/issues
AppUpdatesURL=https://github.com/zodagent/zod-releases/releases
VersionInfoVersion={#AppVersion}
DefaultDirName={localappdata}\{#AppId}\stable\app
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DefaultGroupName=Zod Agent
PrivilegesRequired=lowest
UninstallFilesDir={localappdata}\{#AppId}\uninstall
OutputBaseFilename=ZodAgent-Setup-{#AppVersion}
OutputDir=..\..\artifacts
SetupIconFile=..\..\src\client\assets\branding\icon.ico
UninstallDisplayIcon={app}\bin\launcher.exe
UninstallDisplayName=Zod Agent
WizardStyle=modern
WizardImageFile=art\wizard-side.png,art\wizard-side@2x.png
WizardSmallImageFile=art\wizard-small.png,art\wizard-small@2x.png
WizardImageBackColor=$200F0B
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=no
DisableWelcomePage=no
DisableReadyPage=yes
ShowLanguageDialog=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel1=Welcome to Zod Agent
WelcomeLabel2=Zod Agent will be installed for you on this computer. It keeps itself up to date: each time you open it, it looks for a newer version and offers to install it.%n%nNothing needs administrator rights.
FinishedHeadingLabel=Zod Agent is ready
FinishedLabelNoIcons=Zod Agent has been installed. You can open it from the Start menu or the desktop.
FinishedLabel=Zod Agent has been installed. You can open it from the Start menu or the desktop.

[Tasks]
Name: "desktopicon"; Description: "Add a shortcut to the &desktop"; GroupDescription: "Shortcuts:"
Name: "startup"; Description: "Start Zod Agent when I sign in to Windows (it waits in the tray)"; GroupDescription: "Options:"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Zod Agent"; Filename: "{app}\bin\launcher.exe"; WorkingDir: "{app}\bin"; IconFilename: "{app}\bin\launcher.exe"
Name: "{autodesktop}\Zod Agent"; Filename: "{app}\bin\launcher.exe"; WorkingDir: "{app}\bin"; IconFilename: "{app}\bin\launcher.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ZodAgent"; ValueData: """{app}\bin\launcher.exe"""; Tasks: startup; Flags: uninsdeletevalue

[Run]
; Windows keeps an icon cache: ask it to show the new icon instead of an older one
Filename: "{sys}\ie4uinit.exe"; Parameters: "-show"; Flags: runhidden
Filename: "{app}\bin\launcher.exe"; Description: "Open Zod Agent"; WorkingDir: "{app}\bin"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; the updater keeps its downloads and the web view's cache beside the app folder; go with the app
Type: filesandordirs; Name: "{localappdata}\{#AppId}\stable"
; The {#AppId} root itself is deliberately NOT deleted: it contains this uninstaller's own folder (UninstallFilesDir), and deleting
; the folder the uninstaller is running from fails partway through — the install is left half-removed with no uninstaller to finish
; the job. Inno deletes its own uninstaller files; only an empty "uninstall" folder can remain, which is harmless.

[Code]
var
  KeepData: Boolean;

// A running Zod holds its files: stop it (and the helper programs it started) before removing them. The app offers this uninstaller
// from its own tray menu and passes its process id in ZOD_UNINSTALL_PID, so kill that first — it is the process that is really
// running, whatever it is called — then the image, which takes the helpers with it.
procedure StopZod;
var
  ResultCode: Integer;
  Pid: String;
begin
  Pid := GetEnv('ZOD_UNINSTALL_PID');
  if Pid <> '' then
    Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /PID ' + Pid + ' /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM launcher.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopZod;
  Result := '';
end;

// Where Zod keeps what is yours: the vaults (%USERPROFILE%\.zodagent) and, apart from them, the saved keys and approvals (%APPDATA%\Zod).
// Only a folder that really is Zod's is ever deleted.
function DataFolder: String;
begin
  Result := ExpandConstant('{%USERPROFILE}\.zodagent');
end;

function ConfigFolder: String;
begin
  Result := ExpandConstant('{userappdata}\Zod');
end;

function IsZodData: Boolean;
begin
  Result := DirExists(DataFolder + '\workspace') or FileExists(DataFolder + '\vaults.json') or
            FileExists(DataFolder + '\zodagent.sqlite') or DirExists(DataFolder + '\store');
end;

function IsZodConfig: Boolean;
begin
  Result := DirExists(ConfigFolder + '\secrets') or DirExists(ConfigFolder + '\decisions') or
            DirExists(ConfigFolder + '\agent') or FileExists(ConfigFolder + '\.migrated');
end;

function InitializeUninstall: Boolean;
begin
  Result := True;
  // StopZod is deliberately NOT called here: this runs before the uninstaller has asked anything, so killing Zod first meant the app
  // vanished the moment the tray item was chosen and stayed gone even when the uninstall was then cancelled. It is stopped in
  // CurUninstallStepChanged, after the person has confirmed, so "No" really does leave the app running.
  KeepData := True;
  if IsZodData or IsZodConfig then
    KeepData := MsgBox('Keep your vaults and settings?' + #13#10#13#10 +
      'Yes keeps them (' + DataFolder + ' and ' + ConfigFolder + ') so a new install picks them up.' + #13#10 +
      'No deletes everything Zod saved, including saved keys.', mbConfirmation, MB_YESNO) = IDYES;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    StopZod; // every question has been answered and the files are about to go
  if (CurUninstallStep = usPostUninstall) and (not KeepData) then
  begin
    if IsZodData then DelTree(DataFolder, True, True, True);
    if IsZodConfig then DelTree(ConfigFolder, True, True, True);
  end;
end;
