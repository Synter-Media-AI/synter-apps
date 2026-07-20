/** @type {import('next').NextConfig} */
const nextConfig = {
  // No special configuration required. The Synter API key is read from
  // process.env.SYNTER_API_KEY inside server code only and is never
  // exposed to the client bundle (it is not prefixed with NEXT_PUBLIC_).
};

export default nextConfig;
