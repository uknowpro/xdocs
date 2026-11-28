import { recentConnectionProbes } from "./xcode-diagnostic";
import type { SessionConnection } from "./xcode-session";

const probeLabels = { text: "텍스트", image: "이미지", pdf: "PDF" };

export default function ConnectionProbeHistory({ connection }: { connection: SessionConnection }) {
  const probes = recentConnectionProbes(connection);
  if (!probes.length) return null;
  return <details className="connection-probe-history">
    <summary>이 연결의 검사 기록</summary>
    <ul>{probes.map(probe => <li key={probe.probe}>
      {probeLabels[probe.probe]} · {probe.passed ? "통과" : "확인 필요"} · <time dateTime={probe.checkedAt}>{new Date(probe.checkedAt).toLocaleString()}</time>
    </li>)}</ul>
  </details>;
}
