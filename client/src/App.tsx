import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Navbar from './components/navbar';
import Home from './views/Home';
import AnimeDetail from './views/AnimeDetail';
import WorkDetail from './views/WorkDetail';
import './App.css'
import Login from './views/Login';
import SignUP from './views/SignUp';
import Recommendations from './views/Recommendations';
import Search from './views/Search';
import Library from './views/Library';
import CatalogPage from './views/CatalogPage';
import { RouteTransition, ScrollPositionManager } from "./components/RouteTransition";
import { LibraryProvider } from "./hooks/useLibrary";

function AnimatedAppRoutes() {
  const location = useLocation();

  return (
    <>
      <ScrollPositionManager />
      <RouteTransition>
        <Routes location={location}>
          <Route path="/" element={<Home/>}/>
          <Route path="/anime" element={<CatalogPage type="ANIME"/>}/>
          <Route path="/manga" element={<CatalogPage type="MANGA"/>}/>
          <Route path="/anime/:id" element={<AnimeDetail/>}/>
          <Route path="/works/:provider/:type/:id" element={<WorkDetail/>}/>
          <Route path="/recommendations" element={<Recommendations/>}/>
          <Route path="/search" element={<Search/>}/>
          <Route path="/library" element={<Library/>}/>
          <Route path="/auth/signin" element={<Login/>}/>
          <Route path="/auth/signup" element={<SignUP/>}/>
        </Routes>
      </RouteTransition>
    </>
  );
}

function App() {
  useEffect(() => {
    if ("startViewTransition" in document && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.documentElement.classList.add("has-view-transitions");
    }
    return () => document.documentElement.classList.remove("has-view-transitions");
  }, []);

  return(
    <Router>
      <LibraryProvider>
        <Navbar />
        <AnimatedAppRoutes />
      </LibraryProvider>
    </Router>
  );
};

export default App;
