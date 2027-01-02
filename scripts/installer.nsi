; Установщик для сборки на Linux (npm run dist:linux). Права администратора не нужны.
Unicode true
!cd ".."
!define VERSION "0.5.9"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PawnPawnWhimsicalJourneys"
Name "PawnPawn Whimsical Journeys"
OutFile "release\PawnPawn-Whimsical-Journeys-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\PawnPawn Whimsical Journeys"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "release\.icon-ico\icon.ico"
UninstallIcon "release\.icon-ico\icon.ico"
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"
Page directory "" "" CheckFolder
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
AutoCloseWindow true

Function CheckFolder
  ; Разрешаем обновление игры, но не распаковываем её поверх чужих файлов.
  IfFileExists "$INSTDIR\PawnPawn.exe" done
  ClearErrors
  FindFirst $0 $1 "$INSTDIR\*.*"
  IfErrors done
  loop:
    StrCmp $1 "" empty
    StrCmp $1 "." next
    StrCmp $1 ".." next
    FindClose $0
    MessageBox MB_OK|MB_ICONEXCLAMATION "Выберите пустую папку или папку, где уже установлена PawnPawn Whimsical Journeys."
    Abort
  next:
    FindNext $0 $1
    IfErrors empty loop
  empty:
    FindClose $0
  done:
FunctionEnd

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
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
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
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 done
  Delete "$DESKTOP\PawnPawn Whimsical Journeys.lnk"
  Delete "$SMPROGRAMS\PawnPawn Whimsical Journeys.lnk"
  DeleteRegKey HKCU "${KEY}"
  done:
SectionEnd
