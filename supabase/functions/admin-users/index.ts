import { withSupabase } from "npm:@supabase/server@1";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: noStoreHeaders });
}

const LOWERCASE = "abcdefghjkmnpqrstuvwxyz";
const UPPERCASE = "ABCDEFGHJKMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%*-_+=?";
const ALL_CHARACTERS = LOWERCASE + UPPERCASE + DIGITS + SYMBOLS;

function secureRandomInt(max: number): number {
  const range = 0x1_0000_0000;
  const limit = range - (range % max);
  const buffer = new Uint32Array(1);

  while (true) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) return buffer[0] % max;
  }
}

function randomCharacter(characters: string): string {
  return characters[secureRandomInt(characters.length)];
}

function generateTemporaryPassword(): string {
  const characters = [
    randomCharacter(LOWERCASE),
    randomCharacter(UPPERCASE),
    randomCharacter(DIGITS),
    randomCharacter(SYMBOLS),
  ];

  while (characters.length < 24) {
    characters.push(randomCharacter(ALL_CHARACTERS));
  }

  // Fisher-Yates usando el generador criptográfico.
  for (let index = characters.length - 1; index > 0; index--) {
    const swapIndex = secureRandomInt(index + 1);
    [characters[index], characters[swapIndex]] = [
      characters[swapIndex],
      characters[index],
    ];
  }

  return characters.join("");
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Método no permitido." }, 405);
    }

    const { supabase, supabaseAdmin } = context;
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData.user) {
      return jsonResponse({ error: "La sesión no es válida o ha expirado." }, 401);
    }

    // El rol se consulta en la base de datos; nunca se confía en React ni en el body.
    const { data: callerProfile, error: callerProfileError } = await supabaseAdmin
      .from("profiles")
      .select("role, membership_status, must_change_password")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (callerProfileError) {
      return jsonResponse({ error: "No se pudo verificar el rol del solicitante." }, 500);
    }

    if (
      !callerProfile ||
      callerProfile.role !== "admin" ||
      callerProfile.membership_status !== "approved" ||
      callerProfile.must_change_password !== false
    ) {
      return jsonResponse({ error: "No tienes permisos para administrar miembros." }, 403);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "El cuerpo de la solicitud no es JSON válido." }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Los datos enviados no son válidos." }, 400);
    }

    const input = body as Record<string, unknown>;
    const action = typeof input.action === "string" ? input.action : "list";

    if (action === "list") {
      const [profilesResult, usersResult] = await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("id, display_name, avatar_url, avatar_path, color, role, membership_status, must_change_password, created_at")
          .order("created_at", { ascending: false }),
        supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 }),
      ]);

      if (profilesResult.error || usersResult.error) {
        return jsonResponse({ error: "No se pudo cargar la lista de miembros." }, 500);
      }

      const emailById = new Map(
        usersResult.data.users.map((user) => [user.id, user.email ?? ""]),
      );

      const members = profilesResult.data.map((profile) => ({
        ...profile,
        email: emailById.get(profile.id) ?? "",
      }));

      return jsonResponse({ members });
    }

    if (action !== "create") {
      return jsonResponse({ error: "La operación solicitada no existe." }, 400);
    }

    const email = typeof input.email === "string"
      ? input.email.trim().toLowerCase()
      : "";
    const displayName = typeof input.displayName === "string"
      ? input.displayName.trim()
      : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return jsonResponse({ error: "Ingresa una dirección de correo válida." }, 400);
    }

    if (displayName.length < 1 || displayName.length > 80) {
      return jsonResponse({ error: "El nombre debe tener entre 1 y 80 caracteres." }, 400);
    }

    const temporaryPassword = generateTemporaryPassword();

    // createUser es una operación administrativa y solo se ejecuta en el servidor.
    const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: { full_name: displayName },
    });

    if (createError || !createdData.user) {
      const message = createError?.message ?? "No se pudo crear el usuario.";
      const status = /already|registered|exists/i.test(message) ? 409 : 400;
      return jsonResponse({ error: message }, status);
    }

    // Confirma que el trigger de la migración 004 creó el perfil esperado.
    const { data: createdProfile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, display_name, role, membership_status, must_change_password")
      .eq("id", createdData.user.id)
      .maybeSingle();

    const profileIsCorrect =
      !profileError &&
      createdProfile &&
      createdProfile.role === "member" &&
      createdProfile.membership_status === "approved" &&
      createdProfile.must_change_password === true;

    if (!profileIsCorrect) {
      await supabaseAdmin.auth.admin.deleteUser(createdData.user.id);
      return jsonResponse(
        {
          error: "No se pudo verificar el perfil del nuevo usuario. La creación fue revertida. Revisa el trigger de la migración 004.",
        },
        500,
      );
    }

    // La contraseña temporal se devuelve una sola vez y nunca se escribe en logs.
    return jsonResponse(
      {
        user: {
          id: createdData.user.id,
          email: createdData.user.email,
          displayName: createdProfile.display_name,
          role: createdProfile.role,
          membershipStatus: createdProfile.membership_status,
          mustChangePassword: createdProfile.must_change_password,
        },
        temporaryPassword,
      },
      201,
    );
  }),
};
