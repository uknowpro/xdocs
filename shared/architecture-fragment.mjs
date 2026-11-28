import { allComponents, newComponent } from "./architecture.mjs";

export function copyFragment(source, occupied, duplicate = false) {
  const mapped = new Map(source.map(node => [node.id, newComponent(node.kind).id]));
  const labels = new Set(occupied.map(node => node.label));
  const names = new Set(occupied.flatMap(node => node.props.name ? [node.kind + "|" + node.props.name] : []));
  function unique(value, used, prefix, separator, max) {
    let copy = value;
    for (let i=2; used.has(prefix + copy); i++) {
      const suffix = separator + i;
      copy = value.slice(0,max-suffix.length) + suffix;
    }
    used.add(prefix + copy);
    return copy;
  }
  return source.map(node => {
    const props = { ...node.props };
    if (props.arguments) props.arguments = props.arguments.replace(/(?<!\$)\$\{(\s*[\w-]+\.)(n_[\w]+)(?=[.\[\s}])/g,
      (match,kind,id) => mapped.has(id) ? "${" + kind + mapped.get(id) : match);
    for (const [key, spec] of Object.entries(allComponents[node.kind].fields)) {
      if (spec.ref && mapped.has(props[key])) props[key] = mapped.get(props[key]);
    }
    if (duplicate && props.name) props.name = unique(props.name,names,node.kind + "|","-",63);
    return { ...node, props, id:mapped.get(node.id),
      label:duplicate ? unique(node.label,labels,""," · ",200) : node.label,
      x:Math.min(node.x + 40,10000), y:Math.min(node.y + 40,10000) };
  });
}
