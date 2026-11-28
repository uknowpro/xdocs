import { useSyncExternalStore } from "react";

type Slot = {
  signal: AbortSignal;
  start: (release: () => void) => void;
  cancel: () => void;
  position?: (position:number, active:number, waiting:number) => void;
};
const queues = new Map<string, { active: number; waiting: Slot[] }>();
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function serverOrigin(endpoint: string) {
  try {
    return new URL(endpoint).origin;
  } catch {
    return "";
  }
}
function capacity(origin: string) {
  return Math.min(
    8,
    Math.max(
      1,
      Number(localStorage.getItem("xdocs.xcode.capacity." + origin)) || 2,
    ),
  );
}
export function useCapacity(origin: string) {
  return useSyncExternalStore(subscribe, () => capacity(origin));
}
export function useServerLoad(origin:string) {
  const packed=useSyncExternalStore(subscribe,()=>{
    const queue=queues.get(origin);
    return (queue?.active || 0)+"/"+(queue?.waiting.length || 0);
  });
  const [active,waiting]=packed.split("/").map(Number);
  return {active,waiting};
}
export function setCapacity(origin: string, value: number) {
  localStorage.setItem("xdocs.xcode.capacity." + origin, String(Math.max(1,Math.min(8,Math.round(value) || 2))));
  drain(origin);
  notify();
}
function drain(origin: string) {
  const queue = queues.get(origin);
  if (!queue) return;
  while (queue.active < capacity(origin) && queue.waiting.length) {
    const slot = queue.waiting.shift()!;
    slot.signal.removeEventListener("abort", slot.cancel);
    queue.active++;
    let released=false;
    slot.start(() => {
      if(released) return;
      released=true;
      queue.active--;
      drain(origin);
    });
  }
  if (!queue.active && !queue.waiting.length) queues.delete(origin);
  queue.waiting.forEach((slot,i)=>slot.position?.(i+1,queue.active,queue.waiting.length));
  notify();
}
export async function acquireServer(origin: string, signal: AbortSignal, position?:Slot["position"]) {
  signal.throwIfAborted();
  const queue = queues.get(origin) ?? { active: 0, waiting: [] };
  queues.set(origin, queue);
  return new Promise<() => void>((resolve, reject) => {
    const slot: Slot = {
      signal,
      position,
      start: resolve,
      cancel() {
        queue.waiting = queue.waiting.filter((item) => item !== slot);
        reject(signal.reason);
        drain(origin);
      },
    };
    signal.addEventListener("abort", slot.cancel, { once: true });
    queue.waiting.push(slot);
    drain(origin);
  });
}
