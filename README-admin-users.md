# Agenda Social — administración inicial de miembros

## Archivos incluidos

- `supabase/functions/admin-users/index.ts`: Edge Function protegida para listar miembros y crear cuentas con contraseña temporal.
- `src/pages/AdminPage.tsx`: panel de creación y listado de miembros.
- `src/pages/AdminPage.css`: estilos del panel.
- `src/App.tsx`: rutas e integración del panel administrativo.

## Despliegue de la Edge Function

1. En Supabase, abre el proyecto y entra en **Edge Functions**.
2. Selecciona **Deploy a new function** → **Via Editor**.
3. Crea la función con el nombre `admin-users`.
4. Reemplaza el contenido de `index.ts` por el archivo local `supabase/functions/admin-users/index.ts`.
5. Mantén activada la verificación JWT (`verify_jwt`).
6. Despliega la función.

La función utiliza `@supabase/server@1`, con modo de autenticación `user`. No agregues claves secretas a `.env.local`, React ni al repositorio. El SDK obtiene las claves de entorno del runtime de Supabase.

## Integración local

Copia las carpetas `src/pages` y `supabase/functions` a la raíz del proyecto local. Reemplaza `src/App.tsx` por el archivo incluido.

Comprueba que `src/main.tsx` mantenga `BrowserRouter` y `AuthProvider`, y que `src/contexts/AuthContext.tsx` incluya `must_change_password` en la interfaz Profile y en el SELECT de loadProfile.

Luego ejecuta:

```bash
npm run build
npm run dev
```

Inicia sesión con el administrador y abre `/admin`.

## Operaciones disponibles

- `POST` con `{ "action": "list" }`: devuelve los perfiles y los correos de los primeros 200 usuarios de Auth.
- `POST` con `{ "action": "create", "displayName": "Nombre", "email": "persona@correo.com" }`: crea un usuario confirmado, con rol `member`, membresía `approved` y `must_change_password = true`, si el trigger 004 está instalado correctamente.

La contraseña temporal se genera en el servidor y se devuelve una sola vez. Debe comunicarse al miembro por un canal privado. No se guarda ni se registra en logs.

## Seguridad

- La función requiere un JWT de usuario válido.
- Comprueba en la base de datos que el llamante sea un administrador aprobado y con contraseña definitiva.
- `supabaseAdmin` se utiliza solo dentro de Edge Functions.
- Nunca expongas una secret key ni `service_role` en el navegador o en GitHub.
