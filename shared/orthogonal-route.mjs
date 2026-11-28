// Prefer open corridors between the visible headers. Keep explicit anchors at the
// ends, and let the caller retain manual waypoints independently of this search.
export function orthogonalRoute(start, end, obstacles, size) {
  const [x1, y1] = start;
  const [x2, y2] = end;
  const clearance = 3;
  const blocked = obstacles.map(({x, y, w, h}) =>
    [x - clearance, y - clearance, x + w + clearance, y + h + clearance]);
  const xs = new Set([4, size.width - 4, x1, x2, (x1 + x2) / 2, x1 + 12, x2 + 12, x1 - 12, x2 - 12]);
  const ys = new Set([4, size.height - 4, y1, y2, (y1 + y2) / 2, y1 + 12, y2 + 12, y1 - 12, y2 - 12]);
  for (const [left, top, right, bottom] of blocked) {
    xs.add(left - 1);
    xs.add(right + 1);
    ys.add(top - 1);
    ys.add(bottom + 1);
  }
  const within = (min, max, start, end, limit, lanes) => {
    // Give nearby gutters priority. This keeps selection interactive on big canvases.
    const distance = value => Math.max(min - value, value - max, 0) + Math.abs(value - (min + max) / 2) / 100;
    return [...new Set([start, end, 4, limit - 4, ...[...lanes].filter(value => value > 0 && value < limit).sort((a,b) => distance(a) - distance(b)).slice(0,48)])];
  };
  const columns = () => within(Math.min(x1,x2), Math.max(x1,x2), x1, x2, size.width, xs);
  const rows = () => within(Math.min(y1,y2), Math.max(y1,y2), y1, y2, size.height, ys);
  function hit([ax,ay], [bx,by]) {
    if (ax === bx && ay === by) return 0;
    return blocked.reduce((count, [left,top,right,bottom]) => count + Number(ax === bx
      ? ax >= left && ax <= right && Math.max(ay,by) >= top && Math.min(ay,by) <= bottom
      : ay >= top && ay <= bottom && Math.max(ax,bx) >= left && Math.min(ax,bx) <= right), 0);
  }
  let best;
  let bestCost = Infinity;
  function check(points) {
    const compact = points.filter((p,i) => !i || p[0] !== points[i-1][0] || p[1] !== points[i-1][1]);
    let cost = 0;
    for (let i=1; i<compact.length; i++) {
      const a = compact[i-1], b = compact[i];
      cost += Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + 6 + 100_000 * hit(a,b);
      if (cost >= bestCost) return;
    }
    if (cost < bestCost) { bestCost = cost; best = compact; }
  }
  if (x1 === x2 || y1 === y2) check([start,end]);
  const xLanes = columns(), yLanes = rows();
  for (const x of xLanes) check([start,[x,y1],[x,y2],end]);
  for (const y of yLanes) check([start,[x1,y],[x2,y],end]);
  if (bestCost >= 100_000) {
    for (const x of xLanes) {
      for (const y of yLanes) {
        check([start,[x,y1],[x,y],[x2,y],end]);
        check([start,[x1,y],[x,y],[x,y2],end]);
      }
    }
  }
  return best || [start,end];
}
