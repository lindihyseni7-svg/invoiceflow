import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactCompiler: false,
  serverExternalPackages: ["pdfjs-dist", "tesseract.js", "tesseract.js-core", "@napi-rs/canvas", "sharp", "postgres", "nodemailer"],
  // Files that are opened by their name while the server runs. The build can't see that it needs them.
  outputFileTracingIncludes: { "/**": ["./server/migrations/*", "./samples/photo.*", "./node_modules/tesseract.js/**", "./node_modules/tesseract.js-core/**", "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*", "./node_modules/pdfjs-dist/legacy/build/*", "./node_modules/@napi-rs/canvas*/**"] },
  headers: async () => [{ source: "/((?!api/).*)", headers: [
    { key: "x-content-type-options", value: "nosniff" }, { key: "referrer-policy", value: "same-origin" }, { key: "x-frame-options", value: "DENY" }, { key: "permissions-policy", value: "camera=(self), microphone=(), geolocation=()" },
    { key: "content-security-policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : " 'wasm-unsafe-eval'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` },
  ] }],
};
export default config;
