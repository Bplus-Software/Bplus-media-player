Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"
${StrStr}
${UnStrStr}
!define EXE "Bplus Media Player.exe"
!define OLDEXE "B+.exe"
Name "B+ Media Player 1.0.44"
OutFile "../dist/Bplus-Media-Player-1.0.44-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Bplus Software\bplus media player"
InstallDirRegKey HKCU "Software\Bplus" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID zlib
VIProductVersion "1.0.44.0"
VIAddVersionKey "ProductName" "B+ Media Player"
VIAddVersionKey "FileDescription" "B+ per-user installer"
VIAddVersionKey "FileVersion" "1.0.44"
VIAddVersionKey "CompanyName" "Bplus Software"
VIAddVersionKey "LegalCopyright" "Bplus Software"
!define MUI_ABORTWARNING
!define MUI_ICON "installer.ico"
!define MUI_UNICON "installer.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "header.bmp"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Arabic"

 ; Stable upgrade identity: HKCU uninstall key Bplus. No versioned key or MSI GUID.
Var OLDDIR
Function .onInit
 SetShellVarContext current
 ; v1.5 and later record this value in both stable locations.
 ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "InstallLocation"
 StrCmp $0 "" legacy_path
 IfFileExists "$0\${EXE}" found_inst 0
 IfFileExists "$0\${OLDEXE}" 0 legacy_path
 found_inst:
 StrCpy $INSTDIR $0
 Goto path_ready
 legacy_path:
 ; v1.2-v1.4 used the same fixed folder but did not record InstallLocation.
 ; Recover only our exact known uninstaller filename. Do not execute registry text.
 ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "UninstallString"
 StrCmp $0 "" path_ready
 StrCpy $1 $0 1
 StrCmp $1 '$\"' 0 unquoted_path
 StrCpy $0 $0 -1 1
 unquoted_path:
 ${GetFileName} "$0" $1
 StrCmp $1 "Uninstall Bplus.exe" 0 path_ready
 ${GetParent} "$0" $1
 IfFileExists "$1\${EXE}" found_leg 0
 IfFileExists "$1\${OLDEXE}" 0 path_ready
 found_leg:
 StrCpy $INSTDIR $1
 path_ready:
 ; Move an install from the old default folder into the Bplus Software parent. Custom folders stay where they are.
 StrCpy $OLDDIR ""
 StrCmp $INSTDIR "$LOCALAPPDATA\Programs\Bplus" 0 move_done
 IfFileExists "$INSTDIR\Uninstall Bplus.exe" 0 move_done
 StrCpy $OLDDIR $INSTDIR
 StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Bplus Software\bplus media player"
 move_done:
FunctionEnd

!macro RegisterType EXT
 WriteRegStr HKCU "Software\Classes\Bplus.${EXT}" "" "B+ ${EXT} media"
 WriteRegStr HKCU "Software\Classes\Bplus.${EXT}\DefaultIcon" "" '$\"$INSTDIR\${EXE}$\",0'
 WriteRegStr HKCU "Software\Classes\Bplus.${EXT}\shell\open\command" "" '$\"$INSTDIR\${EXE}$\" -- $\"%1$\"'
 DeleteRegKey HKCU "Software\Classes\Bplus.${EXT}\shell\open\ddeexec"
 WriteRegStr HKCU "Software\Bplus\Capabilities\FileAssociations" ".${EXT}" "Bplus.${EXT}"
 WriteRegNone HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Bplus.${EXT}"
 WriteRegStr HKCU "Software\Classes\Applications\${EXE}\SupportedTypes" ".${EXT}" ""
!macroend
!macro RemoveType EXT
 DeleteRegKey HKCU "Software\Classes\Bplus.${EXT}"
 DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Bplus.${EXT}"
!macroend

!macro EnsureClosed SUFFIX
 retry_${SUFFIX}:
 ; Include portable copies. Check both the current exe name and the old B+.exe name (upgrade from older installs).
 ; If tasklist is unavailable, retain the executable-lock check below.
 nsExec::ExecToStack /TIMEOUT=5000 '$\"$SYSDIR\tasklist.exe$\" /FI $\"IMAGENAME eq ${EXE}$\" /NH /FO CSV'
 Pop $1
 Pop $2
 StrCmp $1 "0" 0 old_${SUFFIX}
 !if "${SUFFIX}" == "uninstall"
  ${UnStrStr} $3 $2 '$\"${EXE}$\"'
 !else
  ${StrStr} $3 $2 '$\"${EXE}$\"'
 !endif
 StrCmp $3 "" old_${SUFFIX} busy_${SUFFIX}
 old_${SUFFIX}:
 nsExec::ExecToStack /TIMEOUT=5000 '$\"$SYSDIR\tasklist.exe$\" /FI $\"IMAGENAME eq ${OLDEXE}$\" /NH /FO CSV'
 Pop $1
 Pop $2
 StrCmp $1 "0" 0 filecheck_${SUFFIX}
 !if "${SUFFIX}" == "uninstall"
  ${UnStrStr} $3 $2 '$\"${OLDEXE}$\"'
 !else
  ${StrStr} $3 $2 '$\"${OLDEXE}$\"'
 !endif
 StrCmp $3 "" filecheck_${SUFFIX} busy_${SUFFIX}
 filecheck_${SUFFIX}:
 IfFileExists "$INSTDIR\${EXE}" 0 filecheck2_${SUFFIX}
 ClearErrors
 FileOpen $0 "$INSTDIR\${EXE}" a
 IfErrors busy_${SUFFIX}
 FileClose $0
 filecheck2_${SUFFIX}:
 IfFileExists "$INSTDIR\${OLDEXE}" 0 closed_${SUFFIX}
 ClearErrors
 FileOpen $0 "$INSTDIR\${OLDEXE}" a
 IfErrors busy_${SUFFIX}
 FileClose $0
 Goto closed_${SUFFIX}
 busy_${SUFFIX}:
 MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Close every B+ window, including portable copies, before continuing. If B+ is closed, check that this installation folder is writable." /SD IDCANCEL IDRETRY retry_${SUFFIX}
 SetErrorLevel 2
 Abort
 closed_${SUFFIX}:
!macroend

Section "B+"
 !insertmacro EnsureClosed install
 SetShellVarContext current
 SetOutPath "$INSTDIR"
 WriteRegStr HKCU "Software\Bplus\Capabilities" "ApplicationName" "B+ Media Player"
 WriteRegStr HKCU "Software\Bplus\Capabilities" "ApplicationDescription" "Offline video and audio player"
 WriteRegStr HKCU "Software\Bplus\Capabilities" "ApplicationIcon" '$\"$INSTDIR\${EXE}$\",0'
 WriteRegStr HKCU "Software\RegisteredApplications" "Bplus" "Software\Bplus\Capabilities"
 File /r "../dist/win-unpacked/*"
 ; Rename migration (1.0.36): old installs ran as B+.exe. Remove it and its old registry entry; shortcuts and associations are rewritten below.
 Delete "$INSTDIR\${OLDEXE}"
 DeleteRegKey HKCU "Software\Classes\Applications\${OLDEXE}"
 ; v1.7 feature removed: delete bundled whisper engine and any downloaded model.
 RMDir /r "$INSTDIR\resources\whisper"
 RMDir /r "$APPDATA\bplus-player\whisper-models"
 WriteUninstaller "$INSTDIR\Uninstall Bplus.exe"
 StrCmp $OLDDIR "" +2
 RMDir /r "$OLDDIR"
 WriteRegStr HKCU "Software\Bplus" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "Software\Bplus" "AppId" "com.bplus.player"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "AppId" "com.bplus.player"
 ; Same Start Menu group name as the other Bplus apps, in the current user's Programs directory.
 CreateDirectory "$SMPROGRAMS\Bplus Software"
 ClearErrors
 CreateShortcut "$SMPROGRAMS\Bplus Software\B+ Media Player.lnk" "$INSTDIR\${EXE}"
 IfErrors start_shortcut_failed
 ; Remove old shortcuts only once the replacement exists. Do not remove any other app's links.
 Delete "$SMPROGRAMS\B+\B+.lnk"
 RMDir "$SMPROGRAMS\B+"
 Delete "$SMPROGRAMS\B+ Media Player\B+ Media Player.lnk"
 RMDir "$SMPROGRAMS\B+ Media Player"
 Goto start_shortcut_done
 start_shortcut_failed:
 DetailPrint "Could not create the Start Menu shortcut in Bplus Software. Existing Start Menu shortcuts were left in place."
 start_shortcut_done:
 Delete "$DESKTOP\B+.lnk"
 Delete "$DESKTOP\B+ Media Player.lnk"
 CreateShortcut "$DESKTOP\B+ Media Player.lnk" "$INSTDIR\${EXE}"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "DisplayName" "B+ Media Player"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "Publisher" "Bplus Software"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "DisplayVersion" "1.0.44"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "UninstallString" '$\"$INSTDIR\Uninstall Bplus.exe$\"'
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "DisplayIcon" "$INSTDIR\${EXE}"
 WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "NoModify" 1
 WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus" "NoRepair" 1
 WriteRegStr HKCU "Software\Classes\Applications\${EXE}" "FriendlyAppName" "B+ Media Player"
 WriteRegStr HKCU "Software\Classes\Applications\${EXE}\shell\open\command" "" '$\"$INSTDIR\${EXE}$\" -- $\"%1$\"'
 !insertmacro RegisterType mp4
 !insertmacro RegisterType m4v
 !insertmacro RegisterType mov
 !insertmacro RegisterType webm
 !insertmacro RegisterType ogv
 !insertmacro RegisterType ogg
 !insertmacro RegisterType mp3
 !insertmacro RegisterType flac
 !insertmacro RegisterType wav
 !insertmacro RegisterType aac
 !insertmacro RegisterType mkv
 !insertmacro RegisterType avi
 !insertmacro RegisterType wmv
 !insertmacro RegisterType flv
 !insertmacro RegisterType m4a
 !insertmacro RegisterType wma
 !insertmacro RegisterType mpeg
 !insertmacro RegisterType mpg
 !insertmacro RegisterType m2v
 !insertmacro RegisterType mts
 !insertmacro RegisterType m2ts
 !insertmacro RegisterType ts
 !insertmacro RegisterType vob
 !insertmacro RegisterType 3gp
 !insertmacro RegisterType 3g2
 !insertmacro RegisterType asf
 !insertmacro RegisterType divx
 !insertmacro RegisterType f4v
 !insertmacro RegisterType opus
 !insertmacro RegisterType aiff
 !insertmacro RegisterType aif
 !insertmacro RegisterType ape
 !insertmacro RegisterType ac3
 !insertmacro RegisterType dts
 !insertmacro RegisterType amr
 !insertmacro RegisterType alac
 !insertmacro RegisterType mka
 !insertmacro RegisterType mp2
 !insertmacro RegisterType oga
 !insertmacro RegisterType weba
 System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x3000, p 0, p 0)'
SectionEnd
Section "Uninstall"
 !insertmacro EnsureClosed uninstall
 SetShellVarContext current
 Delete "$DESKTOP\B+.lnk"
 Delete "$SMPROGRAMS\B+\B+.lnk"
 RMDir "$SMPROGRAMS\B+"
 Delete "$DESKTOP\B+ Media Player.lnk"
 Delete "$SMPROGRAMS\B+ Media Player\B+ Media Player.lnk"
 RMDir "$SMPROGRAMS\B+ Media Player"
 Delete "$SMPROGRAMS\Bplus Software\B+ Media Player.lnk"
 ; Shared Start Menu group: remove it only if empty.
 RMDir "$SMPROGRAMS\Bplus Software"
 !insertmacro RemoveType mp4
 !insertmacro RemoveType m4v
 !insertmacro RemoveType mov
 !insertmacro RemoveType webm
 !insertmacro RemoveType ogv
 !insertmacro RemoveType ogg
 !insertmacro RemoveType mp3
 !insertmacro RemoveType flac
 !insertmacro RemoveType wav
 !insertmacro RemoveType aac
 !insertmacro RemoveType mkv
 !insertmacro RemoveType avi
 !insertmacro RemoveType wmv
 !insertmacro RemoveType flv
 !insertmacro RemoveType m4a
 !insertmacro RemoveType wma
 !insertmacro RemoveType mpeg
 !insertmacro RemoveType mpg
 !insertmacro RemoveType m2v
 !insertmacro RemoveType mts
 !insertmacro RemoveType m2ts
 !insertmacro RemoveType ts
 !insertmacro RemoveType vob
 !insertmacro RemoveType 3gp
 !insertmacro RemoveType 3g2
 !insertmacro RemoveType asf
 !insertmacro RemoveType divx
 !insertmacro RemoveType f4v
 !insertmacro RemoveType opus
 !insertmacro RemoveType aiff
 !insertmacro RemoveType aif
 !insertmacro RemoveType ape
 !insertmacro RemoveType ac3
 !insertmacro RemoveType dts
 !insertmacro RemoveType amr
 !insertmacro RemoveType alac
 !insertmacro RemoveType mka
 !insertmacro RemoveType mp2
 !insertmacro RemoveType oga
 !insertmacro RemoveType weba
 DeleteRegValue HKCU "Software\Bplus" "InstallLocation"
 DeleteRegValue HKCU "Software\Bplus" "AppId"
 DeleteRegKey HKCU "Software\Bplus\Capabilities"
 DeleteRegValue HKCU "Software\RegisteredApplications" "Bplus"
 DeleteRegKey HKCU "Software\Classes\Applications\${EXE}"
 DeleteRegKey HKCU "Software\Classes\Applications\${OLDEXE}"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Bplus"
 RMDir /r "$INSTDIR"
 ; Shared parent for all B+ programs: removed only when empty (RMDir without /r).
 RMDir "$LOCALAPPDATA\Programs\Bplus Software"
 System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x3000, p 0, p 0)'
SectionEnd
