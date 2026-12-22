// The public half of the release machine's content-signing key (the private half never leaves that machine: ~/.zod/content-signing.pem, or
// ZOD_CONTENT_KEY). An installed app runs downloaded content only when it is signed by this key (desktop/content.js).
export const CONTENT_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAz27/27urVSU8PDY/B/qvpMl21h9/AFqbhwasiHY3sco=
-----END PUBLIC KEY-----`

// The archive is encrypted so the public releases repo does not hold readable code. The key is stored masked (it is not a secret from someone who takes the
// app apart: it keeps the code from being read by anyone who only downloads the archive). The real key is ~/.zod/content-encryption.key on the release machine.
export const CONTENT_SEAL = `34e30765617b2c05718b58970b45ec946dc66303b2fcf05ef05cb105f376d2b3`
