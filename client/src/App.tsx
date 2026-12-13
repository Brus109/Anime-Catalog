import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Navbar from './components/navbar';
import Home from './views/Home';
import AnimeDetail from './views/AnimeDetail';
import './App.css'
import Login from './views/Login';
import SignUP from './views/SignUp';
import Recommendations from './views/Recommendations';
import Search from './views/Search';
import Library from './views/Library';

function App() {
  return(
    <Router>
      <Navbar />
      <Routes>
        <Route path="/" element={<Home/>}/>
        <Route path="/anime/:id" element={<AnimeDetail/>}/>
        <Route path="/recommendations" element={<Recommendations/>}/>
        <Route path="/search" element={<Search/>}/>
        <Route path="/library" element={<Library/>}/>
        <Route path="/auth/signin" element={<Login/>}/> 
        <Route path="/auth/signup" element={<SignUP/>}/>
      </Routes>
    </Router>
  );
};

export default App;
