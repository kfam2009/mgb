# Panel MGB

Panel web para manejar el vMix de MGB (proyecto `MGB 2026.vmix`). Está armado con la misma base que el Panel LU2: un servidor Node sin dependencias, la interfaz en `public/` y un bridge opcional para usarlo publicado en Render.

## Requisitos

- Node.js 18 o más nuevo, o la carpeta `runtime\node.exe` (Node portable) dentro del panel.
- En vMix: Settings > Web Controller activado, puerto 8088.

## Cómo abrirlo

| Situación | Qué abrir |
|---|---|
| Trabajando desde nuestra PC, con el vMix de MGB por ZeroTier | `Abrir Panel MGB - REMOTO ZEROTIER.cmd` (apunta a `172.27.238.134:8088`) |
| En la PC del cliente, donde corre vMix | `Abrir Panel MGB - PC CLIENTE.cmd` (apunta a `127.0.0.1:8088`) |

Se abre solo en `http://localhost:3000`. Si el puerto está ocupado: `.\start-panel.ps1 -Port 3001`.

Para usarlo desde una tablet o celular de la misma red, entrar a `http://IP-DE-LA-PC:3000` y abrir el puerto TCP 3000 en el firewall de Windows.

## Pestañas

- **Cámaras**: cámaras, planos armados (2, 3 y 4 cámaras, 3 y 4 cámaras con video) y videos de apertura y cierre. Rojo es lo que está al aire y verde lo que está en previo.
  - Modo **Directo**: el botón pasa al aire con la transición elegida.
  - Modo **Previo**: el botón carga el previo y se sale con **PASAR**.
  - Abajo de cada botón está **AL PREVIO**, para cargar el previo sin importar el modo.
  - Los videos arrancan siempre desde el principio.
- **Cuadros**: para cada plano (2, 3 y 4 cámaras, con o sin video) se elige qué cámara va en cada cuadro. Cada cuadro conserva su recorte y posición. El marco PNG (capa 9) no se toca.
- **Gráfica**: zócalos de nombre y cargo (GT `MGB - LOWER THIRD`, Overlay 1). Con "con logo" activado, entra y sale junto con el logo animado (Overlay 2). Las placas WhatsApp, Bahía Blanca y Logos redes van al Overlay 3, una por vez.
- **Música**: las 3 músicas de fondo, con fade in y fade out, play/pausa, volumen y mute. También tiene el volumen master.
- **Salida**: streaming, grabación y fundido a negro. Streaming y grabación piden un segundo toque para confirmar.
- **OUT GRÁFICA**: saca zócalo, logo y placas de una vez.

## Monitores (Previo y Program)

- **En la PC de vMix**, con **External activado**: video fluido a 25 cuadros por segundo. El panel lee las cámaras virtuales de vMix con ffmpeg (`runtime\ffmpeg`, copiado del panel LU2):
  - Program: cámara **"vMix Video"** (External 1, en Output).
  - Previo: cámara **"vMix Video External 2"** (External 2, en Preview).
  - En vMix: botón **External** encendido, y en Settings > External Output poner External 2 en **Preview**.
  - Si External está apagado, el panel vuelve solo a capturas (unas 2 por segundo).
- Desde otra PC (por ejemplo, por ZeroTier) se ven igual, abriendo el panel del cliente: `http://IP-DEL-CLIENTE:3000`.
- **Panel corriendo en otra PC** (`REMOTO ZEROTIER`): vMix solo guarda las capturas en su propio disco, así que el Previo no se puede ver. El Program se ve si se activa **LiveLAN** en vMix: el panel lo toma de `/livelan/`, con unos segundos de demora.
- El botón **Monitores** los oculta o los muestra.

## Zócalos guardados

La lista se guarda en `data/zocalos.json`, que **no** se sube a GitHub. Así, actualizar el panel no pisa los zócalos cargados. `data/zocalos.default.json` es solo la lista inicial.

## Cambiar botones

Todo está en `public/mgb-config.js`. Cada botón apunta al input por su **key** de vMix, así que no se rompe si se renombra o se mueve el input. Si se reemplaza un input, hay que copiar la key nueva desde `http://IP-VMIX:8088/api/`.

## Publicado en Render (opcional)

Variables del servicio en Render:

```text
VMIX_ACCESS_MODE=bridge
```

En la PC de vMix abrir `Abrir Bridge MGB.cmd` y pegar la URL publicada. En Render los zócalos guardados se pierden en cada deploy, salvo que se use un disco persistente (`DATA_DIR`).
