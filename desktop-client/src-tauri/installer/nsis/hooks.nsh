; What KUZGUN's setup does beyond Tauri's template. Texts are in the language files next to this one.
; Everything here uses the system's own controls: a second installer, a web view or an animation is not worth
; the rights the setup runs with.

SetFont "Segoe UI" 9
; A file that cannot be written stops the setup; "Ignore" would end in a success that is none.
AllowSkipFiles off
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "$(kzWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(kzWelcomeText)"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE KzWelcomeLeave
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(kzFolder)"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(kzRemoveText)"

Var KzRemoved
Var KzHigh
Var KzLow

; The language question waits for an answer, and an update has nobody to give one: over a copy that was installed
; silently (its choice was never written down) it stood there until somebody noticed. Then the language of Windows
; is taken, English where the setup does not speak it.
!macroundef MUI_LANGDLL_DISPLAY
!macro MUI_LANGDLL_DISPLAY
  !insertmacro MUI_LANGDLL_VARIABLES
  ReadRegStr $mui.LangDLL.RegistryLanguage "${MUI_LANGDLL_REGISTRY_ROOT}" "${MUI_LANGDLL_REGISTRY_KEY}" "${MUI_LANGDLL_REGISTRY_VALUENAME}"
  ${If} $mui.LangDLL.RegistryLanguage != ""
    StrCpy $LANGUAGE $mui.LangDLL.RegistryLanguage
  ${ElseIf} ${Silent}
  ${OrIf} $PassiveMode = 1
    System::Call 'kernel32::GetUserDefaultUILanguage() i.r0'
    IntOp $0 $0 & 0x3FF
    ${If} $LANGUAGE = 1055
    ${AndIf} $0 <> 0x1F
      StrCpy $LANGUAGE 1033
    ${EndIf}
  ${Else}
    LangDLL::LangDialog "Installer Language" "Please select a language." AC ${MUI_LANGDLL_LANGUAGES_CP} ""
    Pop $LANGUAGE
    ${If} $LANGUAGE == "cancel"
      Abort
    ${EndIf}
  ${EndIf}
!macroend

; The finish page, and everything that needs the variables the template declares after including this file.
!macro NSIS_HOOK_PREFINISHPAGE
  !searchparse /noerrors "${VERSION}" "-" KZ_PRERELEASE

  ; NSIS has no Turkish for the page that asks who the program is for. Turkish is the first language added
  ; after this line, so it takes these instead of falling back to English.
  !define MULTIUSER_TEXT_INSTALLMODE_TITLE "Kimler kullanacak?"
  !define MULTIUSER_TEXT_INSTALLMODE_SUBTITLE "${PRODUCTNAME} uygulamasını hangi kullanıcılar için kuracağınızı seçin."
  !define MULTIUSER_INNERTEXT_INSTALLMODE_TOP "Her kullanıcının kasası ayrıdır ve kendi Windows klasöründe durur."
  !define MULTIUSER_INNERTEXT_INSTALLMODE_ALLUSERS "Bu bilgisayarı kullanan herkes için kur"
  !define MULTIUSER_INNERTEXT_INSTALLMODE_CURRENTUSER "Yalnız benim için kur"

  !define MUI_FINISHPAGE_TITLE "$(kzDoneTitle)"
  !define MUI_FINISHPAGE_TEXT "$(kzDoneText)"
  !define MUI_FINISHPAGE_TEXT_LARGE
  !define MUI_FINISHPAGE_RUN_TEXT "$(kzOpen)"
  ; Windows alone may change the default browser; this only opens its page when the user asks.
  !define MUI_FINISHPAGE_LINK "$(kzDefault)"
  !define MUI_FINISHPAGE_LINK_LOCATION "ms-settings:defaultapps"
  !define MUI_FINISHPAGE_LINK_COLOR "0F5F96"
  ; Taken by the next page that copies or removes files, which is the uninstaller's.
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "$KzRemoved"

  ; Going up a version: installing over the old one is the choice that is already made.
  Function KzWelcomeLeave
    ${If} $ReinstallPageCheck == ""
      ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
      ${If} $ExistingVersion != ""
        nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
        Pop $VersionCompareResult
        ${IfThen} $VersionCompareResult = 1 ${|} StrCpy $ReinstallPageCheck 2 ${|}
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; Put the program that was there back when the setup did not finish.
  Function .onInstFailed
    ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe.old"
      ClearErrors
      Delete "$INSTDIR\${MAINBINARYNAME}.exe"
      ${If} ${Errors} ; still running, so it was never replaced
        Delete "$INSTDIR\${MAINBINARYNAME}.exe.old"
      ${Else}
        Rename "$INSTDIR\${MAINBINARYNAME}.exe.old" "$INSTDIR\${MAINBINARYNAME}.exe"
      ${EndIf}
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_PREINSTALL
  Delete "$INSTDIR\${MAINBINARYNAME}.exe.old"
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    CopyFiles /SILENT /FILESONLY "$INSTDIR\${MAINBINARYNAME}.exe" "$INSTDIR\${MAINBINARYNAME}.exe.old"
  ${EndIf}
!macroend

; KUZGUN as one of the browsers and viewers Windows can offer. No default is changed: an extension only gains
; an "Open with" entry, and links stay with the browser the user has.
!define KZ_CLIENT "Software\Clients\StartMenuInternet\${PRODUCTNAME}"

!macro KzClass name
  WriteRegStr SHCTX "Software\Classes\${PRODUCTNAME}.${name}" "" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\${PRODUCTNAME}.${name}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${PRODUCTNAME}.${name}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

!macro KzOffer extension
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities\FileAssociations" ".${extension}" "${PRODUCTNAME}.Document"
  WriteRegStr SHCTX "Software\Classes\.${extension}\OpenWithProgids" "${PRODUCTNAME}.Document" ""
!macroend

; Until 2.0.1 the setup made KUZGUN the machine's program for these files. Give the entry back to what it replaced.
; Installing twice over itself had lost what that was; Windows' own class stands in then.
!macro KzGiveBack extension class windows
  ReadRegStr $0 SHCTX "Software\Classes\.${extension}" ""
  ${If} $0 == "${class}"
    ReadRegStr $1 SHCTX "Software\Classes\.${extension}" "${class}_backup"
    ${If} $1 == ""
    ${OrIf} $1 == "${class}"
      StrCpy $1 "${windows}"
    ${EndIf}
    ${If} $1 == ""
      DeleteRegValue SHCTX "Software\Classes\.${extension}" ""
    ${Else}
      WriteRegStr SHCTX "Software\Classes\.${extension}" "" "$1"
    ${EndIf}
  ${EndIf}
  DeleteRegValue SHCTX "Software\Classes\.${extension}" "${class}_backup"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Only a program that is there and is this version counts as installed.
  !getdllversion "${MAINBINARYSRCPATH}" KZ_BUILT_
  ClearErrors
  GetDLLVersion "$INSTDIR\${MAINBINARYNAME}.exe" $KzHigh $KzLow
  IntOp $0 $KzHigh >> 16
  IntOp $0 $0 & 0xFFFF
  IntOp $1 $KzHigh & 0xFFFF
  IntOp $2 $KzLow >> 16
  IntOp $2 $2 & 0xFFFF
  ${If} ${Errors}
  ${OrIf} "$0.$1.$2" != "${KZ_BUILT_1}.${KZ_BUILT_2}.${KZ_BUILT_3}"
    !insertmacro WriteErrorToConsole "$(kzBroken)$\n"
    Abort "$(kzBroken)"
  ${EndIf}
  Delete "$INSTDIR\${MAINBINARYNAME}.exe.old"

  !insertmacro KzGiveBack "pdf" "${PRODUCTNAME} PDF" ""
  !insertmacro KzGiveBack "html" "${PRODUCTNAME} HTML" "htmlfile"
  !insertmacro KzGiveBack "htm" "${PRODUCTNAME} HTML" "htmlfile"
  DeleteRegKey SHCTX "Software\Classes\${PRODUCTNAME} PDF"
  DeleteRegKey SHCTX "Software\Classes\${PRODUCTNAME} HTML"

  !insertmacro KzClass "Link"
  !insertmacro KzClass "Document"
  WriteRegStr SHCTX "${KZ_CLIENT}" "" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${KZ_CLIENT}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "${KZ_CLIENT}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe"'
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities" "ApplicationDescription" "$(kzAppAbout)"
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities\URLAssociations" "http" "${PRODUCTNAME}.Link"
  WriteRegStr SHCTX "${KZ_CLIENT}\Capabilities\URLAssociations" "https" "${PRODUCTNAME}.Link"
  !insertmacro KzOffer "htm"
  !insertmacro KzOffer "html"
  !insertmacro KzOffer "pdf"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "${KZ_CLIENT}\Capabilities"
  !insertmacro UPDATEFILEASSOC
  ; Said with an administrator's rights, Windows draws only the small pictures anew and an old one stays on the
  ; desktop. The new program says it once more as the user, and leaves; see shell_icons.rs.
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "--renew-icons"
  Pop $0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  StrCpy $KzRemoved "$(kzKept)"
  ; The box on the page before is one choice, this question is the second; `/DELETEAPPDATA` in a silent
  ; removal is explicit already.
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
  ${AndIfNot} ${Silent}
  ${AndIf} $PassiveMode <> 1
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(kzEraseAsk)" IDYES +2
    StrCpy $DeleteAppDataCheckboxState 0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Erasing the data left the script in the user's own context: what was offered to Windows stands in the machine's.
  !insertmacro SetContext
  DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
  DeleteRegKey SHCTX "${KZ_CLIENT}"
  DeleteRegKey SHCTX "Software\Classes\${PRODUCTNAME}.Link"
  DeleteRegKey SHCTX "Software\Classes\${PRODUCTNAME}.Document"
  DeleteRegValue SHCTX "Software\Classes\.htm\OpenWithProgids" "${PRODUCTNAME}.Document"
  DeleteRegValue SHCTX "Software\Classes\.html\OpenWithProgids" "${PRODUCTNAME}.Document"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PRODUCTNAME}.Document"
  ; Every update installs over itself, and the template then keeps our own class as "the one before". Given back to
  ; that, the vault file stood tied to a class that is gone.
  !insertmacro KzGiveBack "kuzgun-vault" "KUZGUN Vault" ""
  ReadRegStr $0 SHCTX "Software\Classes\.kuzgun-vault" ""
  ${If} $0 == ""
    DeleteRegKey SHCTX "Software\Classes\.kuzgun-vault"
  ${EndIf}
  !insertmacro UPDATEFILEASSOC

  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    StrCpy $KzRemoved "$(kzErased)"
    ${If} ${FileExists} "$APPDATA\${BUNDLEID}\*.*"
    ${OrIf} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\*.*"
      StrCpy $KzRemoved "$(kzErasePart)"
    ${EndIf}
  ${EndIf}
!macroend
