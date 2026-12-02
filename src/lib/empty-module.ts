// Stub for optional x402 payment modules dynamically imported by @coinbase/cdp-sdk (a transitive dependency of
// the Base Account connector). AfterBell does not use x402; these are never called at runtime.
const unavailable = () => {
  throw new Error("x402 modules are not bundled in AfterBell");
};
export default unavailable;
export const x402Client = unavailable;
export const registerExactEvmScheme = unavailable;
export const registerExactSvmScheme = unavailable;
export const UptoEvmScheme = unavailable;
export const toClientEvmSigner = unavailable;
