import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "./api";
export default function DocumentPermissions({
  id,
  workspaceRole,pageRole,canManage,
  onClose,
}: {
  id: string;
  workspaceRole?:string;pageRole?:string;canManage:boolean;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<
      { principal: string; role: string; read_only: boolean }[]
    >([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if(!canManage || !api.documentPermissions)return;
    void api.documentPermissions(id)
      .then(setRows)
      .catch((e) => setError(String(e)));
  }, [id,canManage]);
  const label=(role?:string)=>role==="owner"?"소유자":role==="editor"?"편집자":role==="reader"?"열람자":"확인 중";
  const effective=workspaceRole==="reader"?"reader":pageRole || workspaceRole;
  return (
    <div className="overlay">
      <section className="dialog recovery-dialog" role="dialog" aria-label="문서 권한">
        <header>
          <h2>문서 권한</h2>
          <button
            className="icon-button"
            aria-label="문서 권한 닫기"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <dl className="permission-summary">
          <div><dt>워크스페이스 역할</dt><dd>{label(workspaceRole)}</dd></div>
          <div><dt>이 문서의 권한</dt><dd>{label(effective)}</dd></div>
          <div><dt>적용 근거</dt><dd>{effective==="reader" && workspaceRole==="editor"?"문서 읽기 전용 설정":"워크스페이스 역할"}</dd></div>
        </dl>
        {canManage && <h3>구성원별 권한</h3>}
        {error && <p role="alert">{error}</p>}
        {rows.map((row) => (
          <label className="recovery-row" key={row.principal}>
            <span style={{ overflowWrap: "anywhere" }}>
              {row.principal}
              <small> · {label(row.role==="editor" && row.read_only ? "reader":row.role)}{row.role==="editor" && row.read_only?" · 문서 제한":""}</small>
            </span>
            <input
              type="checkbox"
              aria-label={`${row.principal} 읽기 전용`}
              checked={row.role === "reader" || row.read_only}
              disabled={busy || row.role !== "editor"}
              onChange={async (e) => {
                setBusy(true);
                try {
                  setRows(
                    await api.documentPermissions!(
                      id,
                      row.principal,
                      e.target.checked,
                    ),
                  );
                } catch (error) {
                  setError(String(error));
                } finally {
                  setBusy(false);
                }
              }}
            />
            읽기 전용
          </label>
        ))}
      </section>
    </div>
  );
}
