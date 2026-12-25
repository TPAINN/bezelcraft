declare module 'gltf-validator' {
  const validator: { validateBytes(data: Uint8Array, options?: object): Promise<unknown> };
  export default validator;
}
declare module 'opentype.js' {
  const opentype: { parse(buffer: ArrayBuffer): unknown };
  export default opentype;
}
