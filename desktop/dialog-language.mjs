const english = {
  "Markdown 보관함 선택": "Select a Markdown vault",
  "증분 백업을 저장할 상위 폴더": "Select a parent folder for incremental backups",
  "증분 백업 저장소 선택": "Select an incremental backup repository",
  "복원한 페이지 사본을 저장할 상위 폴더": "Select a parent folder for recovered page copies",
  "검증할 xdocs 백업 선택": "Select an xdocs backup to verify",
  "시험 복원 사본을 저장할 상위 폴더": "Select a parent folder for the test restore",
  "백업 사본을 저장할 상위 폴더": "Select a parent folder for the backup",
  "이미지 / PDF": "Images and documents",
  "설치된 앱에서 원본 문서 열기": "Open the source document in an installed app",
  "작성본 사본을 저장할 상위 폴더": "Select a parent folder for the output copy",
  "현재 도면에서 추출하고 init한 Terraform 디렉터리": "Select the initialized Terraform directory exported from this diagram",
  "Kustomize 프로젝트 폴더 선택": "Select a Kustomize project folder",
  "분석할 프로젝트 폴더 선택": "Select a project folder to analyze",
  "Helm values 파일": "Helm values file",
  "Windows Word 도우미 저장": "Save the Windows Word helper",
  "docxtpl과 의존성 휠 폴더 선택": "Select the folder with docxtpl and its dependency wheels",
  "이 Word 양식을 사용하시겠습니까?": "Use this Word form?",
  "Word 선택 영역 가져오기": "Import a selection from Word",
  "시트 테이블 가져오기": "Import sheet table",
  "Excel·CSV 폴더 가져오기": "Import Excel or CSV folder",
  "첨부파일 저장 후 열기": "Save and open attachment",
  "Markdown 폴더 가져오기": "Import Markdown folder",
  "취소": "Cancel",
  "로컬 휠로 설치": "Install from local wheels",
  "PyPI에서 설치": "Install from PyPI",
  "고급 Word 양식에 python-docx-template가 필요합니다.": "Advanced Word forms require python-docx-template.",
  "Python 3로 앱 전용 환경을 만듭니다. 로컬 설치는 신뢰하는 docxtpl 0.20.2와 의존성 .whl 파일이 있는 폴더를 사용합니다. 설치 위치: {0}":
    "Python 3 creates an environment for this app. For local installation, use a folder with trusted docxtpl 0.20.2 and dependency .whl files. Installation folder: {0}",
  "HTTP로 전송 허용": "Allow plain HTTP",
  "이 주소 허용": "Allow this address",
  "이 서버로 세션 내용을 전송할까요?": "Send session content to this server?",
  "API 토큰, 대화 기록, 선택한 첨부와 스킬이 HTTP 평문으로 전송됩니다. 신뢰하는 사내망에서만 허용하세요.":
    "The API token, conversation history, selected attachments, and skills will be sent over unencrypted HTTP. Allow only on a trusted private network.",
  "대화 기록, 선택한 첨부와 스킬, 설정한 API 키를 전송합니다.":
    "The conversation history, selected attachments, skills, and configured API key will be sent.",
  "이 허용은 앱을 종료할 때까지 유지됩니다.": "This permission lasts until you quit the app.",
  "{0} 파일을 직접 읽을 수 없습니다.": "Could not read {0} directly.",
  "권한·암호·DRM은 우회하지 않습니다. 로컬 앱에서 인증 후 허용되는 CSV/탭 구분 UTF-8 TXT로 내보내고 다시 가져오세요.":
    "Permissions, passwords, and DRM remain in effect. Sign in to the local app, export to CSV or tab-separated UTF-8 text if permitted, then import again.",
  "로컬 Excel / 기본 앱으로 열기": "Open in local Excel or the default app",
  "원본만 노트에 첨부": "Attach the original to a note",
  "Excel에서 읽기 전용으로 가져오기": "Import read-only from Excel",
};

export function dialogText(language, message, ...values) {
  const localized = language === "en" && Object.hasOwn(english, message) ? english[message] : message;
  return values.length ? localized.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)])) : localized;
}
