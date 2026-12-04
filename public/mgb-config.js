// Configuración del panel MGB.
// Cada botón apunta a un input de vMix por su KEY (no cambia aunque se renombre
// o se mueva el input). Si se reemplaza un input en vMix, actualizar la key acá.
// Proyecto vMix: D:\REDES\MGB\STREAMINGS\GRAFICA STREAMING\MGB 2026.vmix

window.MGB_CONFIG = {
  // Cámaras y fuentes en vivo
  camaras: [
    { label: "Plano General", key: "9f1ea90a-5b85-4f02-8f68-de6ec33079d9" },
    { label: "PTZ Rotación", key: "fcd15d79-367d-409c-b257-88aa31e255a4" },
    { label: "PTZ", key: "fefb637d-12a0-440a-a54f-311e52392d37" },
    { label: "Móvil", key: "47aeda3c-f1b7-4e54-86ec-6e2fcce90e49" },
    { label: "USB Video", key: "77b2e80b-6fb7-479e-9dc3-7fbfe6b0563f" },
    { label: "Llamada", key: "355ff581-90d7-43c2-9750-cca7e3371764" },
    { label: "Pantalla PC", key: "19b60b21-cddc-4ff9-86d6-3751bce16c97" },
    { label: "Instagram", key: "80b0144d-2618-4627-a56f-85b4b1370215" }
  ],

  // Planos armados (VirtualSet)
  planos: [
    { label: "2 cámaras", key: "37f112e3-35cd-4a0f-a2be-cf8b82647d43" },
    { label: "3 cámaras", key: "96cf0c3d-a7b8-4656-83bc-eef2849049e3" },
    { label: "4 cámaras", key: "721e162e-d0b0-4b31-80b0-bef62c7492c9" },
    { label: "3 cámaras y video", key: "450c1429-8b3f-40a6-9d8a-4ddf21aa64f0" },
    { label: "4 cámaras y video", key: "b5288f04-9b77-4c60-8060-494caa9b9482" }
  ],

  // Cuadros de los planos (capas de cada VirtualSet)
  cuadros: {
    // capas que no se tocan desde el panel (9 = marco PNG del plano)
    capasFijas: [9],
    nombres: { 0: "Fondo", 1: "Cuadro 1", 2: "Cuadro 2", 3: "Cuadro 3", 4: "Cuadro 4", 5: "Video" },
    // fuentes que se pueden poner en un cuadro (además de las cámaras)
    extras: [
      { label: "Fotos (lista)", key: "f81ca935-c2be-457b-b6f3-6d44c2efe1e6" },
      { label: "Ya comienza", key: "996fe584-0f2c-4ca0-b767-95b71f21d804" }
    ]
  },

  // Videos de apertura / cierre (al salir al aire arrancan desde el principio)
  videos: [
    { label: "Ya comienza", key: "996fe584-0f2c-4ca0-b767-95b71f21d804" },
    { label: "Hasta la próxima", key: "378feb37-6a07-4ef6-a331-cc6fa73dbee4" }
  ],

  // Zócalo de nombre (GT) -> Overlay 1
  zocalo: {
    key: "e8ea5bec-5121-4cc5-af28-cb4de4eaa5a7",
    field: "TextBlock1.Text",
    overlay: 1,
    separador: " - "
  },

  // Logo animado del zócalo -> Overlay 2
  logoZocalo: { label: "Logo zócalo", key: "26aa2f5e-25b5-42a0-b137-c62e2633766a", overlay: 2 },

  // Placas (imágenes) -> Overlay 3, una por vez
  placas: {
    overlay: 3,
    items: [
      { label: "WhatsApp", key: "b5040882-9ffc-4031-95e6-6883969172a0" },
      { label: "Bahía Blanca", key: "10ba565a-f181-44f8-8475-0717e616e95c" },
      { label: "Logos redes", key: "a55aaf91-a0a4-47e1-a7d6-0b818c531ea1" }
    ]
  },

  // Lista de fotos de la capacitación
  fotos: { label: "Fotos", key: "f81ca935-c2be-457b-b6f3-6d44c2efe1e6" },

  // Música de fondo
  musica: {
    volumenFade: 60, // volumen al que sube con "Fade in"
    fadeMs: 2000,
    items: [
      { label: "Right Field", key: "3b7470f3-2ca4-4f89-b109-ac7486277e54" },
      { label: "Ready Or Not", key: "59076c18-a98c-4b1e-a86e-1e50efbd9702" },
      { label: "Red Car", key: "20db8d3f-b480-443f-bbdc-1c2c9af74183" }
    ]
  },

  // Cada cuánto se lee el estado de vMix (ms)
  refrescoMs: 1000
};
