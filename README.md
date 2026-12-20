# Emma · Creador d’horaris

Eina web per importar dades GTFS i generar cartells d’horaris de transport
públic modulars, accessibles i preparats per imprimir.

## Funcions actuals

- Importació de fitxers GTFS ZIP al navegador.
- Selecció de línia, sentit i període de servei.
- Plantilla A4 de recorregut i horaris.
- Plantilla A4 d’horaris complets.
- Adaptació per a línies normals i circulars.
- Paginació automàtica dels horaris extensos.
- Personalització visual i modes de servei diürn i nocturn.

Sense Supabase configurat, Emma funciona en local i els GTFS no surten del
navegador. Amb Supabase, el processament continua sent al navegador, però
l’original ZIP i les edicions es desen al compte i es recuperen des d’**Els meus
projectes**. Cada ZIP nou comença un projecte independent.

## Desenvolupament local

Requereix Node.js 22 o superior.

```bash
npm ci
npm run dev
```

El projecte queda disponible a `http://localhost:3000`.

### Demo local de comptes i projectes

`pnpm demo` obre [Emma en local](http://127.0.0.1:3018/). L’accés amb
Google és simulat. Amb correu es pot crear un compte amb dades de prova,
canviar-ne el nom o la contrasenya i eliminar-lo. Els comptes, projectes,
carpetes i GTFS es desen en aquest navegador (IndexedDB), no a Supabase.

Per provar la recuperació: entra, crea una carpeta o deixa el projecte sense
carpeta, fes **Nou horari → Carrega un GTFS de mostra**, edita’l i prem **Desa**.
Tria un nom i, opcionalment, una carpeta. Després, prem **Desa els canvis**
per actualitzar el mateix projecte: Emma no desa les edicions automàticament.
Fes servir **Obre** per accedir a **Els meus projectes** i reprendre un horari:
es recuperen el GTFS i les edicions,
amb el mateix disseny, parades, període, vista i zoom. El menú de tres punts
permet canviar el nom, moure o eliminar un projecte.
Sense compte, els projectes desats i els GTFS es queden en aquest navegador.
La vista principal mostra les carpetes primer i els projectes independents
sota seu. Obre una carpeta per veure’n les subcarpetes i els projectes.
Pots arrossegar un projecte o una carpeta a una altra carpeta o a un element
del camí superior. També ho pots fer amb **Mou a una carpeta**, al menú de
tres punts. No es pot moure una carpeta dins d’una subcarpeta seva.

El mode de demo només funciona en loopback i està desactivat per defecte.
No fa cap canvi al projecte de Supabase ni al web publicat.

El botó rodó del perfil obre el compte, els projectes, l’ajuda i la pàgina
**El projecte**. El formulari d’ajuda simula l’enviament en la demo.

## Verificació

```bash
npm run build
npm test
```

La compilació genera un web estàtic dins de `dist/client`.

## Publicació a GitHub Pages

El workflow `.github/workflows/deploy-pages.yml` compila i publica Emma quan
s’envia un canvi a la branca `main`.

Per evitar haver de configurar rutes internes, es recomana crear un repositori
de pàgina d’usuari o d’organització amb el nom exacte:

```text
<compte>.github.io
```

Després cal activar **Settings → Pages → Source → GitHub Actions** al repositori.

```bash
git remote add origin https://github.com/<compte>/<compte>.github.io.git
git push -u origin main
```

La publicació resultant estarà disponible a `https://<compte>.github.io`.

### Accés i projectes al núvol

El pilot de GitHub Pages ofereix accés amb Google i projectes privats a
Supabase. També es pot obrir l’editor sense compte, però aquest mode no desa
res al núvol. L’[avís provisional](https://atmbarcelonaoficial-glitch.github.io/privacitat/) és públic. L’accés per correu
i el formulari de contacte no estan activats en aquesta versió.

> **Projecte de l’ATM existent:** l’esquema de les quatre migracions de desembre
> de 2026 (inclosa la de subcarpetes) es va aplicar al projecte
> `lkolvouvlbojwlcwfscy` des de l’editor SQL.
> Abans de fer-hi el primer `db push`, verifica l’esquema i concilia l’historial
> remot amb `supabase migration repair --status applied` per a les versions
> `20261214090631`, `20261214111238`, `20261214111824` i `20261218093114`.
> No les tornis a executar.

1. Crea un projecte Supabase dedicat, amb la Data API activa. Aplica la migració
   de `supabase/migrations/` amb la CLI de Supabase, verificant primer el
   projecte enllaçat. Crea la taula privada de projectes i el bucket privat
   d’originals; les polítiques RLS aïllen els projectes i fitxers per compte.
2. A **Authentication → URL Configuration**, configura el **Site URL** i els
   **Redirect URLs** amb l’URL exacte de producció
   (`https://atmbarcelonaoficial-glitch.github.io/`). Afegeix l’URL local només
   al projecte de prova si el necessites.
3. Habilita els registres, sense sessions anònimes de Supabase. Si més endavant
   s’activa l’accés per correu, mantén la confirmació i configura
   [un servidor SMTP propi](https://supabase.com/docs/guides/auth/auth-smtp) amb
   un remitent verificat: el servei de correu integrat no envia enllaços a
   usuaris externs a l’equip del projecte. Un cop verificat l’enviament,
   configura `EMMA_EMAIL_AUTH=1` a les variables de GitHub Actions i torna a
   desplegar. Això activa l’alta amb verificació i l’accés amb contrasenya.
   En local, el mateix interruptor de compilació és `NEXT_PUBLIC_EMMA_EMAIL_AUTH=1`.
4. Habilita [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
   amb un client OAuth web de Google Cloud i només els permisos bàsics
   d’identificació (`openid`, `email` i `profile`). Registra el callback que mostra Supabase
   (`https://<project-ref>.supabase.co/auth/v1/callback`) a Google. Introdueix
   el secret OAuth i les credencials SMTP només al tauler de Supabase.
   Per al botó oficial de Google Identity Services, afegeix l’origen del web a
   **Authorized JavaScript origins** i el Client ID públic a la variable
   `EMMA_GOOGLE_WEB_CLIENT_ID` de GitHub Actions. Usa el mateix client que a
   Supabase. Aquest flux valida la credencial Google amb `signInWithIdToken`
   i un nonce per intent; no fa l’intercanvi de codi amb el secret OAuth.
5. A GitHub, ves a **Settings → Secrets and variables → Actions → Variables**
   i crea `EMMA_SUPABASE_URL` amb la Project URL i
   `EMMA_SUPABASE_PUBLISHABLE_KEY` amb la clau `sb_publishable_…`. Aquests
   valors són públics i s’incorporen en compilar. Per a una prova local,
   configura `NEXT_PUBLIC_EMMA_SUPABASE_URL` i
   `NEXT_PUBLIC_EMMA_SUPABASE_PUBLISHABLE_KEY`. No hi posis claus secretes ni
   de `service_role`.
6. Comprova l’accés amb Google i, si s’ha activat el correu, també amb una
   adreça externa. Amb dues sessions de prova, verifica que l’una no pot llegir
   ni canviar els projectes i GTFS de l’altra.
   El workflow de Pages atura la publicació si falta cap variable de Supabase.

### Administració i baixa del compte

- L’administrador d’ATM ha d’entrar una primera vegada amb Google. Després,
  aplica `supabase/provision-emma-admin.sql` al projecte dedicat, substituint
  l’adreça de mostra pel correu verificat de l’administrador. La concessió es
  vincula a l’ID del compte amb la identitat de Google comprovada.
- El menú **Administració** només apareix si la base de dades reconeix
  l’administrador. El panell permet cercar usuaris i consultar els projectes
  desats en mode de lectura. No crea sessions dels usuaris, no permet editar
  com ells i registra les consultes d’espais i de projectes.
- Desplega `emma-account-remove` amb la verificació JWT activa. La funció
  demana una sessió recent, protegeix el compte administrador i elimina
  primer els fitxers del compte, abans d’eliminar-ne el compte i les dades
  relacionades. Les claus privilegiades només es llegeixen al servidor.

El ZIP es desa en fragments privats per admetre fitxers de fins a 128 MiB a
Emma; l’espai total del projecte continua subjecte als límits de Supabase.
Els logos per defecte s’emmagatzemen separadament dels fitxers de cada
projecte, dins la mateixa àrea privada del compte. Es copien als horaris
nous; la reobertura d’un horari manté els logos de la versió desada.

### Enviament del formulari d’ajuda

Quan s’activi el correu real, verifica que la funció `emma-support` està desplegada al mateix
projecte Supabase d’Emma, amb la verificació JWT del gateway activada.
Configura els secrets `EMMA_SUPPORT_TO` (bústia interna de suport),
`EMMA_SUPPORT_FROM` (remitent del domini verificat),
`EMMA_SUPPORT_ORIGIN` (origen exacte del web, sense barra final) i
`RESEND_API_KEY` ([Resend](https://resend.com/docs/api-reference/emails/send-email)).
Només quan estigui configurat, compila amb `NEXT_PUBLIC_EMMA_SUPPORT_MAIL=1`.
El navegador no rep la bústia de destinació ni la clau. La funció només envia
per a comptes amb correu verificat, usa aquest correu com a adreça de resposta
i deduplica els enviaments per compte en finestres de cinc minuts.
