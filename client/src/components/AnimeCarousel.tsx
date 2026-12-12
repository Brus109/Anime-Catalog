import { Swiper, SwiperSlide } from 'swiper/react';
import { Link } from 'react-router-dom';
import { Autoplay, Navigation } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/navigation';
import '../styles/AnimeCarousel.css';
import {Anime} from "../types/anime";

type Props = {
  title: string;
  description?: string;
  animeList: Anime[];
};

function AnimeCarousel({title, description, animeList}: Props){
    return (
        <section className='carousel-section'>
            <div className="carousel-header">
                <div>
                    <span className="carousel-kicker">Collection</span>
                    <h2>{title}</h2>
                </div>
                {description ? <p>{description}</p> : null}
            </div>

            {animeList.length === 0 ? (
                <div className="carousel-empty-state">
                    <strong>Esta seccion todavia no tiene resultados.</strong>
                    <p>Cuando el backend devuelva contenido, apareceran aqui los titulos disponibles.</p>
                </div>
            ) : (
                <Swiper 
                    modules={[Autoplay, Navigation]}
                    spaceBetween={18}
                    slidesPerView={1.15}
                    loop={animeList.length > 5}
                    watchOverflow={true}
                    navigation={true}
                    autoplay={{delay:2800,disableOnInteraction:false}}
                    breakpoints={{
                        640: { slidesPerView: 2.15, spaceBetween: 18 },
                        900: { slidesPerView: 3.2, spaceBetween: 20 },
                        1180: { slidesPerView: 4.25, spaceBetween: 22 }
                    }}
                >
                    {animeList.map((anime) => (
                        <SwiperSlide key={anime.id}>
                            <Link to={`/anime/${anime.id}`} className="slideCard">
                                <div className="imageWrapper">
                                    <img src={anime.image} alt={anime.title} />
                                    <div className="gradientOverlay"></div>
                                    <div className="cardMeta">
                                        <span className="cardTag">Anime</span>
                                        <h3>{anime.title}</h3>
                                        <p>{anime.synopsis?.slice(0, 88) || "Descubre mas detalles de esta serie en su ficha completa."}</p>
                                    </div>
                                </div>
                            </Link>
                        </SwiperSlide>
                    ))}
                </Swiper>
            )}
        </section>
    )

}

export default AnimeCarousel;
