// robots.txt platformy – politika V1 (ADR-0017, bod 5): vyhľadávanie a odpovede AI áno, tréning AI nie. Rovnaký
// text na bráne (site/robots.txt, kontroluje CI) aj na portáloch (verejný Worker); v R2 nie je. Len ASCII.
// The platform's robots.txt (policy V1): search and AI answers yes, AI training no; same text everywhere.

export const ROBOTS_TXT = `# Prometeum: search and AI answers yes, AI training no (ADR-0017)
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /

User-agent: Amazonbot
User-agent: Applebot-Extended
User-agent: Bytespider
User-agent: CCBot
User-agent: ClaudeBot
User-agent: FacebookBot
User-agent: Google-CloudVertexBot
User-agent: Google-Extended
User-agent: GPTBot
User-agent: Meta-ExternalAgent
Disallow: /
`;

/** robots.txt je text RFC 9309, UTF-8. / Media type of robots.txt. */
export const ROBOTS_TXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
export const ROBOTS_TXT_PATH = '/robots.txt';
