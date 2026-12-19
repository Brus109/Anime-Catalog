# Biblioteca de demostración

La vista de biblioteca usa fixtures únicamente si se inicia el frontend en `development` con `REACT_APP_LIBRARY_PREVIEW=fixture` o `empty`. Son ejemplos locales con portadas SVG embebidas; no se leen ni escriben datos de biblioteca, no se llaman proveedores externos y no se modifica el backend. En producción estas opciones se ignoran.

## Muestra completa

En PowerShell, desde la raíz del repositorio:

```powershell
cd client
$env:REACT_APP_LIBRARY_PREVIEW = 'fixture'
$env:REACT_APP_CATALOG_PREVIEW = 'fixture'
Remove-Item Env:REACT_APP_LIBRARY_API_MODE -ErrorAction SilentlyContinue
npm start
```

Abre `http://localhost:3000/library`. El backend no es necesario para esa ruta. La vista incluye anime, manga, manhwa, manhua, novelas, diferentes estados, favoritos, identidades pendientes y portadas ausentes. Los enlaces resueltos abren fichas locales del catálogo de demostración.

En el modo fixture, prueba la búsqueda parcial, filtros combinados, ordenamiento, selector de estado, estrella de favoritos y acción `Quitar`. Los cambios solo viven en memoria de la página; `Restablecer muestra` vuelve a cargar los fixtures originales. No se usa `fetch`, no hay persistencia local y no se escribe en MySQL.

## Biblioteca vacía

Detén el servidor y vuelve a iniciarlo con:

```powershell
cd client
$env:REACT_APP_LIBRARY_PREVIEW = 'empty'
$env:REACT_APP_CATALOG_PREVIEW = 'fixture'
Remove-Item Env:REACT_APP_LIBRARY_API_MODE -ErrorAction SilentlyContinue
npm start
```

Para salir del modo demo, detén el proceso y elimina las variables de la sesión:

```powershell
Remove-Item Env:REACT_APP_LIBRARY_PREVIEW -ErrorAction SilentlyContinue
Remove-Item Env:REACT_APP_CATALOG_PREVIEW -ErrorAction SilentlyContinue
Remove-Item Env:REACT_APP_LIBRARY_API_MODE -ErrorAction SilentlyContinue
```

Create React App fija las variables al iniciar; reinicia el servidor después de cambiarlas.

## API real

El modo normal es `legacy`. Para seleccionar explícitamente la API unificada en un entorno aprobado, configura `REACT_APP_LIBRARY_API_MODE=unified` antes de iniciar el frontend y habilita `LIBRARY_WORK_IDENTITY_ENABLED=true` solo en el backend de ese entorno. Ambos servicios deben apuntar al esquema 001–009 ya aplicado y comprobado. No uses `anime_catalog` o `anime_catalog_test` para preview ni cambies esas variables como parte de esta guía.

No existe fallback automático de unificado a legacy: un `404`, `401`, error de esquema o error de red se informa como un estado distinto y no origina escrituras a otra API.

Con `REACT_APP_LIBRARY_API_MODE=unified`, la interfaz usa el ID de la entrada personal (texto decimal, sin convertirlo a `number`) para PATCH de estado, PUT/DELETE explícitos de favorito y DELETE de la entrada. La API legacy sigue usando sus rutas originales de anime; no ofrece control de favoritos y la UI no lo presenta como una operación disponible.
