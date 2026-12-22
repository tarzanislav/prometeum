# „Dnes v Prometeu“ – zapnutie, návrat a núdzové vypnutie
*English: Owner's checklist for daily content (ADR-0019, point 3): three rollout steps, the way back and the emergency switch. The order matters – the website must understand the new manifest before anything prints it.*

**Ako to funguje:** stránky s denným obsahom sa tlačia dopredu – jedna základná (bez dňa) a jedna na každý z 15 dní. Zoznam vytlačených stránok je v súbore, ktorému hovoríme manifest. Web si z neho vyberie dnešnú stránku; keď ju nenájde, ukáže základnú, nikdy nie iný deň.

**Kde sme (22. 12. 2026):** pripravený je krok 1. Kroky 2 a 3 čakajú na správu portálov – kým nie je hotová, na ostrý web sa nič netlačí. Presné názvy tlačidiel v správe sem koordinátor doplní, keď vzniknú.

## Zapnutie v troch krokoch

Poradie nemeň a kroky nespájaj do jedného dňa.

**Krok 1 – web sa naučí nový manifest.** Návštevník nevidí žiadnu zmenu.
1. Zlúč PR, na ktorý ti koordinátor pošle odkaz.
2. V Cloudflare otvor **Workers & Pages** → `prometeum-verejna` → **Deployments**. Najnovšia verzia má mať čas po zlúčení. Zapíš si jej označenie – k nej sa pri návrate vrátiš.
3. Otvor portál v anonymnom okne. Má vyzerať ako predtým.

**Krok 2 – správa začne tlačiť dni.** Návštevník stále nevidí žiadnu zmenu.
1. Počkaj, kým koordinátor potvrdí, že krok 1 beží na ostrom webe.
2. V správe zapni tlač dní **pre jeden portál** (knižnica).
3. Po 2 minútach otvor úvod a stránku „Dnes v Prometeu“ v slovenčine, češtine aj angličtine. Majú vyzerať ako predtým.
4. Ak sa ukáže „Stránka je dočasne nedostupná“, vypni tlač dní, **daj portál vytlačiť znova** a napíš koordinátorovi. Samotné vypnutie nestačí.
5. Nechaj to bežať aspoň dva dni. Správa má každý deň pridať nový deň na koniec okna.

**Krok 3 – web začne dni ukazovať.**
1. Zlúč PR ku kroku 3.
2. Po nasadení otvor „Dnes v Prometeu“ v anonymnom okne. Dátum na stránke má byť dnešný.
3. Na druhý deň ráno to skontroluj znova.

## Núdzové vypnutie dní

**Kedy:** v dennom obsahu je niečo zlé a oprava jedného záznamu nestačí alebo by trvala dlho. Bežnú chybu oprav alebo vyraď priamo v zázname – platí do 2 minút.

1. V správe klikni na vypnutie dní. Smieš to ty alebo redaktor „Dnes“.
2. Do 2 minút sa všade ukážu základné stránky bez denného obsahu. Nič sa nemaže a nič nové sa netlačí.
3. Vypnuté ostane, kým ho nezapneš – ani automatická denná tlač ho sama nezapne.
4. **Ak je problém v obrázku,** vypnutie nestačí: zo stránok zmizne, no kto pozná jeho adresu, otvorí ho ďalej. Pokračuj postupom [Stiahnuť obsah hneď](stiahnut-obsah-hned.md).

**Keď správa nefunguje:** vráť web ku kroku 1 (nižšie). Dni potom neukazuje žiadny portál.

## Návrat

| Odkiaľ → kam | Ako | Pozor |
|---|---|---|
| krok 3 → krok 1 | Cloudflare → `prometeum-verejna` → **Deployments** → verzia z kroku 1 → **Rollback** | bezpečné kedykoľvek; napíš koordinátorovi, aby zmenu vrátil aj v kóde – inak ju ďalšie nasadenie zapne späť |
| krok 2 → krok 1 | v správe vypni tlač dní a daj portály vytlačiť znova | – |
| pred krok 1 | **najprv** v správe vypni tlač dní a vytlač znova **všetky** portály, až potom **Rollback** na staršiu verziu | staršia verzia nový manifest nepozná: portál by vo väčšine miest **hneď** hlásil nedostupnosť |

Každý krok, vypnutie aj návrat zapíš do denníka v [zona.md](zona.md) (kap. 10): dátum, čo a prečo.
