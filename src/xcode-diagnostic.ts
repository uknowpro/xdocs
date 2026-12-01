/// <reference types="vite/client" />
import { chatCompletionsEndpoint } from "../desktop/builder-model.mjs";
import { translate } from "./locale";
import { api } from "./api";
import { acquireServer } from "./xcode-queue";
import type { SessionConnection } from "./xcode-session";
import image from "./assets/diagnostics/sample.png?inline";
import pdf from "./assets/diagnostics/sample.pdf?inline";

export type Probe = "text" | "image" | "pdf";
type ProbeResult = { probe: Probe; passed: boolean; checkedAt: string };
type ConnectionProbes = { key: string; results: ProbeResult[] };
const probeStorage = "xdocs.xcode.probes.v1";

function probeKey(connection: SessionConnection) {
  try {
    return JSON.stringify([chatCompletionsEndpoint(connection.endpoint).href, connection.model.trim(), connection.profile]);
  } catch { return ""; }
}

function probeHistory(): ConnectionProbes[] {
  try {
    const records = JSON.parse(localStorage.getItem(probeStorage) || "[]");
    return Array.isArray(records) ? records : [];
  } catch { return []; }
}

export function recentConnectionProbes(connection: SessionConnection) {
  return probeHistory().find(entry => entry.key === probeKey(connection))?.results ?? [];
}

export function recordConnectionProbe(connection: SessionConnection, probe: Probe, passed: boolean) {
  const key = probeKey(connection);
  if (!key || !connection.model.trim()) return;
  const records = probeHistory();
  const previous = records.find(entry => entry.key === key)?.results || [];
  const results = [...previous.filter(result => result.probe !== probe), { probe, passed, checkedAt: new Date().toISOString() }];
  try { localStorage.setItem(probeStorage, JSON.stringify([{ key, results }, ...records.filter(entry => entry.key !== key)].slice(0, 30))); }
  catch { /* The current test result is still visible if local storage is unavailable. */ }
}
export function diagnosticInput(kind: Probe) {
  const prompt = {
    type: "text",
    text: "Return only the six characters shown in the attachment.",
  };
  if (kind === "image")
    return [prompt, { type: "image_url", image_url: { url: image } }];
  if (kind === "pdf")
    return [
      prompt,
      { type: "file", file: { filename: "sample.pdf", file_data: pdf } },
    ];
  return "Reply with OK.";
}
export function diagnosticResult(kind: Probe, answer: string) {
  const connection = translate("설정한 모델에서 SSE 텍스트 응답을 받았습니다.");
  if (kind === "text") return { text: connection, passed: true };
  const expected = kind === "image" ? "BIRD72" : "MOON43";
  const passed = answer.toUpperCase().includes(expected);
  const result = translate(passed ? "샘플 판독에 성공했습니다." : "샘플의 문자와 응답이 일치하지 않습니다.");
  return { text: connection + " " + result, passed };
}


export class ConnectionTestCanceled extends Error {}

export async function testXcodeConnection(
  connection: SessionConnection & { key: string },
  probe: Probe,
  id: string,
  signal: AbortSignal,
) {
  const { endpoint, model } = connection;
  let address: URL;
  try {
    address = chatCompletionsEndpoint(endpoint);
  } catch {
    throw Error("주소 · HTTP 또는 HTTPS API 주소를 확인하세요.");
  }
  if (!model.trim()) throw Error("모델 · 서버에서 사용하는 모델명을 입력하세요.");
  if (!api.xcodeChat || !api.xcodeAuthorize) throw Error("연결 테스트는 데스크톱 앱에서 실행합니다.");
  signal.throwIfAborted();
  if (!await api.xcodeAuthorize(endpoint))
    throw new ConnectionTestCanceled("서버 전송을 취소했습니다.");
  const release = await acquireServer(address.origin, signal);
  try {
    signal.throwIfAborted();
    const answer = await api.xcodeChat({
      id,
      ...connection,
      model: model.trim(),
      messages: [{ role: "user", content: diagnosticInput(probe) }],
    });
    signal.throwIfAborted();
    return diagnosticResult(probe, answer);
  } finally {
    release();
  }
}

export function diagnosticFailure(error: unknown) {
  const detail = (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")
    .replace(/^\[XCODE_RETRY\] /, "");
  if (/HTTP (401|403)\b/.test(detail))
    return translate("인증 · API 토큰 또는 이 모델의 접근 권한을 확인하세요. ({0})", detail.match(/HTTP \d+/)?.[0]);
  if (/모델을 찾을 수 없습니다/.test(detail)) return translate("모델 · 서버에서 제공하는 정확한 모델 ID를 확인하세요.");
  if (/HTTP 404\b/.test(detail)) return translate("주소 또는 모델 · 서버가 HTTP 404를 반환했습니다. 요청 경로와 모델 ID를 확인하세요.");
  if (/HTTP 407\b/.test(detail)) return translate("인증 · 사내 프록시 인증과 접근 권한을 확인하세요.");
  return translate(detail);
}

export function connectionFailureDetails(message: string, endpoint: string, model: string) {
  const status = /\bHTTP (\d{3})\b/.exec(message)?.[1];
  const code = /\((ERR_[A-Z0-9_]{1,60})\)/.exec(message)?.[1];
  const stage = /인증서/.test(message) ? "TLS 인증서" :
    /프록시/.test(message) ? "프록시" :
    /DNS|서버 주소를 찾을 수 없/.test(message) ? "DNS 확인" :
    /서버 응답 시간이 초과/.test(message) ? "응답 대기" :
    /다른 경로로 이동/.test(message) ? "리디렉션" :
    /SSE 응답|스트림/.test(message) ? "응답 스트림" :
    /모델 연결이 중단|서버에 연결할 수 없|서버에 도달할 수 없/.test(message) ? "서버 연결" :
    status ? "HTTP 응답" : /Chat Completions.*주소|서버 주소를 먼저 확인/.test(message) ? "API 주소 확인" : "";
  if (!stage) return;
  let target: URL | undefined;
  try { target = chatCompletionsEndpoint(endpoint); } catch { /* Invalid input stays out of the report. */ }
  return {
    address: target?.href,
    stage: translate(stage),
    status,
    copy: [
      translate("xcode 연결 진단"),
      translate("단계 · {0}", translate(stage)),
      target && translate("서버 · {0}", target.origin),
      model.trim() && translate("모델 · {0}", model.trim()),
      status && "HTTP " + status,
      code && translate("오류 코드 · {0}", code),
    ].filter(Boolean).join("\n"),
  };
}
