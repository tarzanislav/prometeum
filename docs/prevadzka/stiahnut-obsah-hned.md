# Stiahnuť obsah hneď
*English: Emergency takedown for the owner: block the address, unpublish and print again, drop every stored copy by changing one number, clean up search engines. What cannot be recalled is said plainly.*

**Kedy:** na portáli je niečo, čo tam nesmie byť ani minútu – fotografia žiaka bez súhlasu, osobný údaj, cudzí obsah. Bežnú opravu textu tak nerieš: po novom zverejnení sa zmení sama do 2 minút.

**Prečo nestačí obsah zmazať:** Cloudflare si pre rýchlosť drží kópie stránok a obrázkov. Pri výpadku úložiska by starú stránku mohol ukazovať ešte 24 hodín.

Kým je portál v stave „pripravujeme“, žiadny obsah z úložiska nepodáva a tento postup netreba.

## Postup

1. **Zablokuj adresu (2 minúty, platí hneď).**
   1. Na portáli klikni na obrázok pravým tlačidlom → *Kopírovať adresu obrázka*. Pri stránke skopíruj adresu z prehliadača.
   2. V Cloudflare otvor `prometeum.app` → **Security** → **Security rules** → **Create rule** → **Custom rule** (v staršom rozhraní **Security** → **WAF** → **Custom rules**).
   3. Pole **URI Path**, podmienka **equals**, hodnota je časť adresy za `prometeum.app` – pri obrázku napríklad `/o/3f9a….jpg`, pri stránke `/novinky/`. Akcia **Block**, potom **Deploy**.
   4. Pravidlo platí pre všetky portály naraz – rovnaká adresa stránky bude chvíľu zablokovaná aj inde. **Úvodnú stránku** (`/`) takto neblokuj, vypol by si aj hlavnú stránku `prometeum.app`; vypni radšej celý portál (nižšie).
   5. Obrázok býva na viacerých stránkach pod jednou adresou. Text na stránke má každý jazyk zvlášť (`/novinky/`, `/cs/novinky/`, `/en/novinky/`) – pridaj ich do toho istého pravidla cez **Or**.
   6. Otvor adresu v anonymnom okne. Má sa ukázať hlásenie o zablokovaní.
2. **Stiahni obsah v správe portálu** a zverejni portál znova. Nová podoba platí do 2 minút. **Kým správa nie je hotová:** napíš koordinátorovi „Stiahni obsah hneď“. Pripraví stránky bez toho obsahu a nahráš ich podľa [sprava.md](sprava.md), kap. 2.
3. **Zahoď všetky uložené kópie (asi 10 minút).** Napíš koordinátorovi: „Stiahni obsah hneď, krok 3.“ Pripraví zmenu jediného čísla v súbore `packages/verejna/src/nazov-kese.ts` (`v1` → `v2`) a pošle ti odkaz. Ty ju zlúčiš. Po nasadení sa staré kópie prestanú používať všetky naraz.
4. **Zmaž súbor z úložiska.** V Cloudflare **R2** → `prometeum-tlac` → priečinok portálu → `o` → súbor s menom z kroku 1 → **Delete**. Až po kroku 2 – inak by stránka odkazovala na chýbajúci obrázok. Staré verzie textov maže správa sama po 7 dňoch; verejne sa k nim nikto nedostane. Kým správa nie je hotová, nemaže sa nič samo – zmaž aj staré stránky podľa zoznamu od koordinátora.
5. **Skontroluj.** Pravidlo z kroku 1 vypni (prepínač, ešte ho nemaž) a v anonymnom okne otvor stránku aj adresu obrázka. Stránka má byť bez obsahu, obrázok má hlásiť 404. Ak je obsah stále vidno, pravidlo hneď zapni a napíš koordinátorovi. Ak je všetko v poriadku, pravidlo zmaž – na incidenty sú len tri.
6. **Vyhľadávače.** V Google Search Console → **Removals** (Odstránenia) → **New request** vlož adresu stránky aj obrázka.
7. **Zapíš to** do denníka v [zona.md](zona.md) (kap. 10): dátum, čo sa stalo, čo si urobil. Bez mien a bez samotného obsahu.

## Vypnúť celý portál

Keď je obsahu viac, je na úvodnej stránke alebo správa nefunguje: portál vypneš v Cloudflare tým istým pravidlom ako v kroku 1: pole **Hostname**, **equals**, napríklad `kniznica.prometeum.app`, akcia **Block**. Ostatné portály a hlavná stránka bežia ďalej.

## Čo sa vrátiť nedá

- Kto obrázok už videl, môže ho mať uložený v počítači alebo v prehliadači (až rok). Odtiaľ ho nezmaže nikto z nás.
- Iné weby a archívy si mohli spraviť vlastnú kópiu – treba im napísať zvlášť.

## Ak ide o osobný údaj

**Údaj na Prometeu:** prevádzkovateľ portálu si ty. Ak hrozí riziko pre dotknutého človeka, oznám to Úradu na ochranu osobných údajov do 72 hodín od zistenia. Ak ide o žiaka, daj **hneď, nie až po oprave**, vedieť aj škole (riaditeľ a zodpovedná osoba).

**Údaj v časopise na webe školy:** zodpovedá škola. Daj jej vedieť hneď; PDF stiahne a o oznámení úradu rozhodne ona.

Toto rozdelenie si raz vopred potvrď so zodpovednou osobou školy.
