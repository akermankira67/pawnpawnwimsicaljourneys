; Установщик для сборки на Linux (npm run dist:linux). Права администратора не нужны.
Unicode true
!cd ".."
!define VERSION "0.5.1"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PawnPawnWhimsicalJourneys"
Name "PawnPawn Whimsical Journeys"
OutFile "release\PawnPawn-Whimsical-Journeys-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\PawnPawn Whimsical Journeys"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "release\.icon-ico\icon.ico"
UninstallIcon "release\.icon-ico\icon.ico"
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
AutoCloseWindow true

Section
  ; Обновление поверх запущенной игры испортило бы файлы.
  IfFileExists "$INSTDIR\PawnPawn.exe" 0 ready
  retry:
    ClearErrors
    FileOpen $0 "$INSTDIR\PawnPawn.exe" a
    IfErrors 0 closed
    MessageBox MB_RETRYCANCEL "PawnPawn Whimsical Journeys сейчас открыта. Закройте её и нажмите «Повтор»." IDRETRY retry
    Abort
  closed:
    FileClose $0
  ready:
  SetOutPath "$INSTDIR"
  File /r "release\win-unpacked\*.*"
  CreateShortCut "$DESKTOP\PawnPawn Whimsical Journeys.lnk" "$INSTDIR\PawnPawn.exe"
  CreateShortCut "$SMPROGRAMS\PawnPawn Whimsical Journeys.lnk" "$INSTDIR\PawnPawn.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "PawnPawn Whimsical Journeys"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\PawnPawn.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Function .onInstSuccess
  Exec '"$INSTDIR\PawnPawn.exe"'
FunctionEnd

Section "Uninstall"
  ; Удаляется только то, что поставил установщик, а не вся папка целиком.
  !include "release\uninstall-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\PawnPawn Whimsical Journeys.lnk"
  Delete "$SMPROGRAMS\PawnPawn Whimsical Journeys.lnk"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
