import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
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
            const res = await fetch("http://localhost:5000/api/auth/signup", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            });

            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || "No pudimos crear la cuenta.");
            }

            setSuccess("Cuenta creada. Revisa tu correo si Supabase requiere confirmacion.");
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
                    <span className="AuthEyebrow">New account</span>
                    <h1>Crea un espacio propio para seguir series con mas orden.</h1>
                    <p>
                        Registra tu cuenta para empezar a guardar favoritos, explorar mejores picks
                        y preparar un perfil listo para crecer con el proyecto.
                    </p>
                    <div className="AuthHighlights">
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Favorites</span>
                            <strong>Guarda lo que vale la pena volver a abrir.</strong>
                        </div>
                        <div className="AuthHighlightCard">
                            <span className="AuthLabel">Ready to grow</span>
                            <strong>La base queda lista para perfil, listas y recomendaciones.</strong>
                        </div>
                    </div>
                </div>

                <div className="AuthContainer">
                    <div className="AuthHeader">
                        <span className="AuthBadge">Sign up</span>
                        <h2>Crea tu cuenta</h2>
                        <p>Solo necesitamos un correo y una contrasena segura.</p>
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
                            <small>Usaremos este correo para autenticacion y recuperacion.</small>
                        </label>

                        <label className="FieldBlock">
                            <span>Password</span>
                            <div className="PasswordField">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Minimo 6 caracteres"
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
                            <small>Elige una contrasena con al menos 6 caracteres.</small>
                        </label>

                        {error ? <p className="AuthMessage error">{error}</p> : null}
                        {success ? <p className="AuthMessage success">{success}</p> : null}

                        <button type="submit" disabled={isSubmitting} className="PrimaryButton">
                            {isSubmitting ? "Creando cuenta..." : "Crear cuenta"}
                        </button>
                    </form>

                    <div className="AuthFooter">
                        <span>
                            Ya tienes cuenta?{" "}
                            <Link to="/auth/signin" className="AuthLink">Inicia sesion</Link>
                        </span>
                    </div>
                </div>
            </section>
        </main>
    );
}

export default SignUp;
