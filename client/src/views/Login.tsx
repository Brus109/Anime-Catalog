import { FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import '../styles/Login.css';
import { setStoredAuthUser } from "../utils/authStorage";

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
            const res = await fetch("http://localhost:5000/api/auth/login", {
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
            navigate(safeRedirect);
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
                    <span className="AuthEyebrow">Member access</span>
                    <h1>Vuelve a tu catalogo sin perder el hilo.</h1>
                    <p>
                        Inicia sesion para guardar animes en tu biblioteca, retomar recomendaciones y mantener
                        tu espacio de anime sincronizado.
                    </p>
                    <div className="AuthHighlights">
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Biblioteca</span>
                            <strong>Recupera lo que dejaste pendiente.</strong>
                        </div>
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Discover weekly</span>
                            <strong>Recibe picks mas utiles y menos ruido.</strong>
                        </div>
                    </div>
                </div>

                <div className="AuthContainer">
                    <div className="AuthHeader">
                        <span className="AuthBadge">Sign in</span>
                        <h2>Entra a tu cuenta</h2>
                        <p>Usa tu correo y tu contrasena para continuar.</p>
                    </div>

                    <form className="AuthForm" onSubmit={handleSubmit}>
                        <label className="FieldBlock">
                            <span>Email</span>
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
                            <span>Password</span>
                            <div className="PasswordField">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Minimo 6 caracteres"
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
                            <small>Tu sesion se valida de forma segura desde el backend.</small>
                        </label>

                        {error ? <p className="AuthMessage error">{error}</p> : null}

                        <button type="submit" disabled={isSubmitting} className="PrimaryButton">
                            {isSubmitting ? "Entrando..." : "Iniciar sesion"}
                        </button>
                    </form>

                    <div className="AuthFooter">
                        <span>
                            Aun no tienes cuenta?{" "}
                            <Link to="/auth/signup" className="AuthLink">Crear cuenta</Link>
                        </span>
                    </div>
                </div>
            </section>
        </main>
    );
}

export default Login;
