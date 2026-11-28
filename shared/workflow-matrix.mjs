const isObject = value => value && typeof value==="object" && !Array.isArray(value);
const valueEqual = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const unknown = value => typeof value==="string" && value.includes("${{");
export function matrixCombinations(matrix) {
  if (!isObject(matrix)) return {rows:[],unresolved:true};
  const dimensions=Object.entries(matrix).filter(([key])=>key!=="include" && key!=="exclude");
  if (dimensions.some(([,values])=>!Array.isArray(values) || values.some(unknown)) ||
      [matrix.include,matrix.exclude].some(value=>value!==undefined && (!Array.isArray(value) || value.some(row=>!isObject(row) || Object.values(row).some(unknown)))))
    return {rows:[],unresolved:true};
  const total=dimensions.reduce((size,[,values])=>size*values.length,1);
  if (total>256) return {rows:[],unresolved:false,overflow:true};
  let first=[{}];
  for (const [axis,values] of dimensions)
    first=first.flatMap(row=>values.map(value=>({...row,[axis]:value})));
  if (!dimensions.length) first=[];
  const exclude=matrix.exclude || [];
  const base=first.filter(row=>!exclude.some(criterion=>Object.entries(criterion).every(([key,value])=>valueEqual(row[key],value))));
  const rows=base.map(row=>({...row}));
  for (const extension of matrix.include || []) {
    const applicable=base.flatMap((row,index)=>Object.entries(extension).every(([key,value])=>!Object.hasOwn(row,key) || valueEqual(row[key],value)) ? [index] : []);
    if (applicable.length) for (const index of applicable) rows[index]={...rows[index],...extension};
    else rows.push({...extension});
    if(rows.length>256) return {rows:[],unresolved:false,overflow:true};
  }
  return {rows,unresolved:false};
}
