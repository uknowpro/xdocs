import updater from "electron-updater";

const recoveryMessages={
  installed:"설치한 버전으로 실행했습니다.",
  previous:"새 버전으로 재시작하지 못했습니다. 이전 버전으로 실행 중입니다.",
  different:"현재 버전이 마지막으로 시도한 업데이트와 다릅니다.",
};
export function initializeUpdates({app,notify,prepareInstall,cancelInstall,journal,engine=updater.autoUpdater}) {
  const installed=app.getVersion();
  let phase="check",installFailure=false;
  let state={status:"idle",version:installed,message:"업데이트를 확인할 수 있습니다."};
  const update=next=>{state={...state,...next};notify(state);};
  const recover=async ()=>{
    if(!journal)return state;
    try {
      const recovery=await journal.inspect(installed);
      if(recovery)update({recovery,message:recoveryMessages[recovery.outcome]});
    } catch {
      update({message:"업데이트 복구 기록을 읽을 수 없습니다."});
    }
    return state;
  };
  const startup=recover();
  engine.autoDownload=false;
  engine.autoInstallOnAppQuit=false;
  engine.allowDowngrade=false;
  engine.allowPrerelease=false;
  engine.on("checking-for-update",()=>update({status:"checking",message:"새 버전 확인 중…"}));
  engine.on("update-available",info=>update({status:"available",version:info.version,message:"새 버전이 있습니다."}));
  engine.on("update-not-available",()=>update({status:"current",version:installed,message:"최신 버전입니다."}));
  engine.on("download-progress",progress=>update({status:"downloading",message:"다운로드 "+Math.round(progress.percent)+"%"}));
  engine.on("update-downloaded",info=>{
    if(!/^\d+\.\d+\.\d+$/.test(info.version)) {
      update({status:"error",message:"정식 버전의 업데이트 파일을 확인해 주세요."});return;
    }
    update({status:"ready",version:info.version,message:"저장 후 다시 시작하면 업데이트합니다."});
  });
  function failed() {
    if(phase==="install") {
      installFailure=true;cancelInstall?.();
      update({status:"ready",message:"설치 시작에 실패했습니다. 현재 버전에서 다시 시도할 수 있습니다."});
    } else update({status:phase==="download"?"available":"error",message:phase==="download"
      ?"업데이트 다운로드나 파일 검증에 실패했습니다. 다시 다운로드할 수 있습니다."
      :"업데이트를 확인하지 못했습니다. 릴리스 배포 여부와 네트워크를 확인해 주세요."});
  }
  engine.on("error",failed);
  return {
    status:async()=>{await startup;return state;},
    async check() {
      await startup;
      if(["installing","downloading","checking"].includes(state.status))return state;
      if(!app.isPackaged) {
        update({status:"development",message:"개발 실행은 git pull 후 npm ci로 업데이트하세요. 보관함은 유지됩니다."});
      } else {
        phase="check";
        try {await engine.checkForUpdates();}catch{failed();}
      }
      return state;
    },
    async download() {
      if(state.status!=="available")throw Error("먼저 새 버전을 확인해 주세요.");
      phase="download";
      update({status:"downloading",message:"업데이트 다운로드 중…"});
      try {await engine.downloadUpdate();}catch{failed();}
      return state;
    },
    async install() {
      if(state.status!=="ready")throw Error("다운로드된 업데이트가 없습니다.");
      phase="install";installFailure=false;
      const target=state.version;
      update({status:"installing",message:"설치 준비 중…"});
      try {
        await journal?.begin(installed,target);
        await prepareInstall();
        engine.quitAndInstall(false,true);
        if(installFailure)await recover();
      } catch {
        failed();
      }
    },
    async dismissRecovery() {
      await startup;
      if(state.status==="installing")throw Error("업데이트 설치를 완료해 주세요.");
      await journal?.clear();
      update({recovery:undefined,message:"업데이트를 확인할 수 있습니다."});
      return state;
    },
  };
}
