// Follow dependents back toward changed declarations, within a single graph.
export function dependentPaths(edges, changed) {
  const dependents = new Map();
  for (const {source,target} of edges) {
    const sources=dependents.get(target) || [];
    if (!sources.includes(source)) sources.push(source);
    dependents.set(target,sources);
  }
  const paths=new Map([...changed].map(id=>[id,[id]])), queue=[...changed];
  for (let i=0; i<queue.length; i++) {
    const current=queue[i];
    for (const id of dependents.get(current) || []) {
      if (paths.has(id)) continue;
      paths.set(id,[id,...paths.get(current)]);
      queue.push(id);
    }
  }
  for (const changedId of changed) paths.delete(changedId);
  return paths;
}
