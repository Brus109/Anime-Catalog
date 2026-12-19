import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import API_BASE_URL from "../utils/apiBaseUrl";
import '../styles/Login.css';

function SignUp() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsSubmitting(true);
        setError("");
        setSuccess("");

        try {
            const res = await fetch(`${API_BASE_URL}/auth/signup`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            });

            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || "No pudimos crear la cuenta.");
            }

            setSuccess("Cuenta creada correctamente. Ya puedes iniciar sesion.");
            setEmail("");
            setPassword("");
        } catch (err) {
            setError(err instanceof Error ? err.message : "No pudimos crear la cuenta.");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <main className="AuthPage">
            <section className="AuthShell reverse">
                <div className="AuthIntroPanel">
                    <span className="AuthEyebrow">Únete a AnimeRep</span>
                    <h1>Tu próxima historia empieza aquí.</h1>
                    <p>
                        Crea una cuenta para organizar los animes que quieres ver y descubrir nuevas series.
                    </p>
                    <div className="AuthHighlights">
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Tu biblioteca</span>
                            <strong>Guarda animes para verlos cuando quieras.</strong>
                        </div>
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">A tu gusto</span>
                            <strong>Explora y organiza tus series favoritas.</strong>
                        </div>
                    </div>
                </div>

                <div className="AuthContainer">
                    <div className="AuthHeader">
                        <span className="AuthBadge">Crear cuenta</span>
                        <h2>Crea tu cuenta</h2>
                        <p>Regístrate con tu correo y una contraseña.</p>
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
                            <small>Lo usaremos para iniciar sesión.</small>
                        </label>

                        <label className="FieldBlock">
                            <span>Contraseña</span>
                            <div className="PasswordField">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Mínimo 6 caracteres"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    minLength={6}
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
                            <small>Debe tener al menos 6 caracteres.</small>
                        </label>

                        {error ? <p className="AuthMessage error">{error}</p> : null}
                        {success ? <p className="AuthMessage success">{success}</p> : null}

                        <button type="submit" disabled={isSubmitting} className="PrimaryButton">
                            {isSubmitting ? "Creando cuenta..." : "Crear cuenta"}
                        </button>
                    </form>

                    <div className="AuthFooter">
                        <span>
                            ¿Ya tienes cuenta?{" "}
                            <Link to="/auth/signin" className="AuthLink" viewTransition>Inicia sesion</Link>
                        </span>
                    </div>
                </div>
            </section>
        </main>
    );
}

export default SignUp;
