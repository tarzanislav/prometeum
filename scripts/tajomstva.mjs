// Tajomstvá v repozitári (CLAUDE.md 2.1, ADR-0018 dodatok, K3-N11) – čisté funkcie pre scripts/check-policy.mjs.
// Druhá vrstva: prvou je secret scanning a push protection GitHubu (docs/prevadzka/github.md), ktoré poznajú viac
// tvarov a zastavia tajomstvo skôr, než sa zverejní. Táto kontrola beží až po nahraní – nájdené tajomstvo treba hneď
// zneplatniť, zmazanie súboru nestačí. Hodnota sa nikdy nevypisuje, len súbor, riadok a druh.
// Secrets in the repository: file names and well-known token shapes. A second layer behind GitHub push protection;
// a value found here is already public and must be revoked. Values are never printed. Risk class R3.

/** Prípona či meno súboru s kľúčom alebo premennými prostredia (meno malými písmenami). / Key and env file names. */
const SUBOR = /\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|env)$|\.env\.|^(?:id_(?:rsa|dsa|ecdsa|ed25519)|credentials)$/;
export const jeSuborTajomstiev = (meno) => SUBOR.test(meno);

// Každý vzor má pevnú predponu a ohraničenú dĺžku, preto je čas lineárny aj na nepriateľskom vstupe.
// Every pattern has a fixed prefix and a bounded length, so matching stays linear.
const VZORY = [
  ['súkromný kľúč', /-----BEGIN (?:[A-Z0-9]{1,12} ){0,3}PRIVATE KEY(?: BLOCK)?-----/g],
  ['token GitHubu', /\bgh[pousr]_[A-Za-z0-9]{36}/g],
  ['token GitHubu', /\bgithub_pat_[A-Za-z0-9_]{36}/g],
  ['token npm', /\bnpm_[A-Za-z0-9]{36}/g],
  ['kľúč AWS', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['kľúč Google', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['token Slacku', /\bxox[abeoprs]-[0-9A-Za-z-]{20}/g],
  ['kľúč Stripe', /\b[rs]k_live_[0-9A-Za-z]{20}/g],
  ['kľúč služby AI', /\bsk-(?:ant|proj|svcacct)-[0-9A-Za-z_-]{20}/g],
  ['token JWT', /\beyJ[0-9A-Za-z_-]{10,512}\.eyJ[0-9A-Za-z_-]{10}/g],
  // Token Cloudflaru nemá vždy rozpoznateľnú predponu, preto podľa mena premennej. / By variable name.
  ['token Cloudflaru', /\b(?:CLOUDFLARE|CF)_(?:API_)?(?:TOKEN|KEY)['"]?[ \t]{0,4}[:=][ \t]{0,4}['"]?[0-9A-Za-z_-]{32}/g],
];

/** Tajomstvá v texte: `{ riadok, druh }`, nikdy hodnota. / Secrets found in a text – never their values. */
export function najdiTajomstva(text) {
  const najdene = [];
  for (const [druh, vzor] of VZORY) {
    let riadok = 1;
    let koniec = text.indexOf('\n');
    for (const zhoda of text.matchAll(vzor)) {
      for (; koniec !== -1 && koniec < zhoda.index; koniec = text.indexOf('\n', koniec + 1)) riadok += 1;
      najdene.push({ riadok, druh });
    }
  }
  return najdene;
}
