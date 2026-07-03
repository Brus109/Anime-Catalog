import Lottie from "lottie-react";
import loadingAnimation from "../resources/circle-loader.json";
import "../styles/Loading.css";

type LoadingProps = {
    compact?: boolean;
};

function Loading({ compact = false }: LoadingProps) {
    return (
        <div className={`LoadingShell${compact ? " compact" : ""}`}>
            <div className="LoadingCard">
                <div className="LoadingGlow" aria-hidden="true"></div>
                <div className="LoadingAnimationWrap">
                    <Lottie
                        animationData={loadingAnimation}
                        loop={true}
                        className="LoadingAnimation"
                    />
                </div>
            </div>
        </div>
    );
}

export default Loading;
