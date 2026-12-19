import { FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import '../styles/Login.css';
import { setStoredAuthUser } from "../utils/authStorage";
import API_BASE_URL from "../utils/apiBaseUrl";

function Login() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsSubmitting(true);
        setError("");

        try {
            const res = await fetch(`${API_BASE_URL}/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            });

            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || "No pudimos iniciar sesion.");
            }

            if (data?.user?.id && data?.user?.email) {
                setStoredAuthUser({
                    id: data.user.id,
                    email: data.user.email,
                    accessToken: data.session?.access_token
                });
            }

            const redirectTo = searchParams.get("redirect");
            const safeRedirect = redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
                ? redirectTo
                : "/";
            navigate(safeRedirect, { viewTransition: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : "No pudimos iniciar sesion.");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <main className="AuthPage">
            <section className="AuthShell">
                <div className="AuthIntroPanel">
                    <span className="AuthEyebrow">Tu cuenta</span>
                    <h1>Continúa donde te quedaste.</h1>
                    <p>
                        Inicia sesión para guardar animes en tu biblioteca y llevar el control de lo que ves.
                    </p>
                    <div className="AuthHighlights">
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Biblioteca</span>
                            <strong>Recupera lo que dejaste pendiente.</strong>
                        </div>
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Descubre</span>
                            <strong>Encuentra tu próxima serie favorita.</strong>
                        </div>
                    </div>
                </div>

                <div className="AuthContainer">
                    <div className="AuthHeader">
                        <span className="AuthBadge">Iniciar sesión</span>
                        <h2>Entra a tu cuenta</h2>
                        <p>Ingresa tu correo y contraseña.</p>
                    </div>

                    <form className="AuthForm" onSubmit={handleSubmit}>
                        <label className="FieldBlock">
                            <span>Correo electrónico</span>
                            <input
                                type="email"
                                placeholder="tuemail@ejemplo.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                            />
                            <small>Usa el correo con el que creaste tu cuenta.</small>
                        </label>

                        <label className="FieldBlock">
                            <span>Contraseña</span>
                            <div className="PasswordField">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Tu contraseña"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                />
                                <button
                                    type="button"
                                    className="PasswordToggle"
                                    onClick={() => setShowPassword((current) => !current)}
                                >
                                    {showPassword ? "Ocultar" : "Mostrar"}
                                </button>
                            </div>
                            <small>Usa la contraseña de tu cuenta.</small>
                        </label>

                        {error ? <p className="AuthMessage error">{error}</p> : null}

                        <button type="submit" disabled={isSubmitting} className="PrimaryButton">
                            {isSubmitting ? "Entrando..." : "Iniciar sesion"}
                        </button>
                    </form>

                    <div className="AuthFooter">
                        <span>
                            ¿Aún no tienes cuenta?{" "}
                            <Link to="/auth/signup" className="AuthLink" viewTransition>Crear cuenta</Link>
                        </span>
                    </div>
                </div>
            </section>
        </main>
    );
}

export default Login;
