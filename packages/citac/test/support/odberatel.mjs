// Skúšobný Worker s väzbou služby na čítač – zastupuje verejnú časť a beží len v testoch vo workerd. `sluzba` vyberá
// skutočný čítač (CITAC) alebo ten istý kód nad pokazeným R2 (PORUCHA, support/porucha.mjs).
// A test Worker bound to the reader over a service binding; `sluzba` picks the real one or the one with a faulty R2.
const HODNOTY = [1, null, undefined, {}, ['kniznica/manifest.json'], { toString: () => 'kniznica/manifest.json' }, () => 'kniznica/manifest.json'];

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const sluzba = searchParams.get('sluzba') === 'porucha' ? env.PORUCHA : env.CITAC;
    const kluc = searchParams.get('kluc');
    try {
      if (pathname === '/pocty') return Response.json(await env.PORUCHA.pocty());
      if (pathname === '/http') {
        const odpoved = await sluzba.fetch(`https://citac.invalid/${kluc}`, { method: searchParams.get('metoda') });
        return Response.json({ status: odpoved.status, hlavicky: [...odpoved.headers.keys()], bajty: (await odpoved.arrayBuffer()).byteLength });
      }
      if (pathname === '/metoda') {
        await sluzba[searchParams.get('metoda')](kluc, 'x');
        return new Response('zavolaná');
      }
      if (pathname === '/hodnoty') return Response.json(await Promise.all(HODNOTY.map((hodnota) => sluzba.get(hodnota))));
      const objekt = await sluzba.get(kluc);
      if (objekt === null) return new Response(null, { status: 404 });
      if (pathname === '/prvy-kus') {
        const citatel = objekt.body.getReader();
        const { value } = await citatel.read();
        await citatel.cancel();
        return Response.json({ velkost: objekt.size, precitane: value.byteLength });
      }
      return new Response(objekt.body, { headers: { 'X-Velkost': String(objekt.size), 'X-Polia': Object.keys(objekt).join() } });
    } catch (error) {
      return new Response(String(error), { status: 500 });
    }
  },
};
