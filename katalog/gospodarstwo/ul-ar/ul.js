(() => {
  "use strict";
  const data = window.hive19Data;
  const $ = id => document.getElementById(id);
  const sourcePage = "https://github.com/opensourcebeehives/Hive_BarcelonaWarre/tree/" + data.revision;
  let viewer, triangles;

  function inflate(base64) {
    return fflate.unzlibSync(Uint8Array.from(atob(base64), char => char.charCodeAt(0)));
  }

  function readTriangles() {
    if (triangles) return triangles;
    const bytes = inflate(data.mesh);
    const buffer = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const vertexCount = buffer.getUint32(0, true), indexCount = buffer.getUint32(4, true);
    const indicesOffset = 8 + 12 * vertexCount;
    const positions = Array.from({length:vertexCount}, (_, i) => {
      const start = 8 + i * 12;
      return [0,4,8].map(offset => buffer.getFloat32(start + offset, true) / 1000);
    });
    triangles = [];
    for (let i = 0; i < indexCount; i += 3) {
      const face = [];
      for (let corner = 0; corner < 3; corner++) {
        const index = buffer.getUint16(indicesOffset + (i + corner) * 2, true);
        face.push(...positions[index]);
      }
      triangles.push(face);
    }
    return triangles;
  }

  $("preview").addEventListener("click", () => {
    viewer = window.open("../../scena-ar.html", "_blank");
    $("status").textContent = viewer ? "" : "Przeglądarka zablokowała nową kartę. Zezwól na otwieranie okien i wybierz przymiarkę ponownie.";
  });

  window.addEventListener("message", event => {
    const origin = location.protocol === "file:" ? "null" : location.origin;
    if (!viewer || event.source !== viewer || event.origin !== origin) return;
    if (event.data?.type === "offgritt-ar-ready") {
      try {
        viewer.postMessage({type:"offgritt-ar-model", model:{
          name:"Barcelona Warré v2.4 · 19 mm", unit:"m", up:"Z", source:"barcelona-warre-19mm",
          scaleMode:"preview", triangles:readTriangles()
        }}, origin === "null" ? "*" : origin);
      } catch (error) {
        $("status").textContent = "Nie udało się otworzyć siatki ula. " + error.message;
      }
    }
  });

  $("order").addEventListener("submit", async event => {
    event.preventDefault();
    const batch = $("label").value.trim(), quantity = $("quantity").valueAsNumber;
    if (!batch || !Number.isSafeInteger(quantity) || quantity < 1) {
      $("status").textContent = "Wpisz nazwę partii i dodatnią, całkowitą liczbę uli.";
      return;
    }
    const variant = {projekt:"Barcelona Warré", wersja:"2.4", nazwa_partii:batch, liczba_uli:quantity,
      skala_produkcji:"1:1", plyta_drewniana_mm:19, pleksi_mm:3, rewizja_zrodla:data.revision};
    try {
      const entries = Object.fromEntries(Object.entries(data.drawings).map(([key, bytes]) => [key, inflate(bytes)]));
      const notes = [
        "Barcelona Warré v2.4: " + batch, "Liczba kompletnych uli: " + quantity, "",
        "Skala produkcji 1:1. DXF Strategies: płyta drewniana 19 mm. DXF Window Cuts: pleksi 3 mm.",
        "STL 3D Strategies: geometria ukośnych kieszeni. Przygotuj ścieżki CAM w pracowni.",
        "Komplet rysunków stanowi wzorzec. Przygotuj części w liczbie wskazanej w zleceniu dla całej partii.",
        "Autor: Open Source Beehives, Barcelona Warré v2.4. CC BY-SA 4.0 – https://creativecommons.org/licenses/by-sa/4.0/",
        "Repozytorium: " + sourcePage, "DXF i STL stanowią kopie oryginałów bez zmiany jednostek i skali.",
        "Przymiarka 3D to triangulacja OBJ (Z w górę), przeliczona na metry. Podgląd nie zmienia rysunków produkcyjnych.",
        "", "Pliki źródłowe i SHA-256:", ...data.sources.map(row => row.url + "\n" + row.sha256)
      ];
      entries["PARTIA-I-ZRODLA.txt"] = fflate.strToU8(notes.join("\n"));
      await window.OffgrittCNC.handoff(entries, batch, variant);
      $("status").textContent = "";
    } catch (error) {
      $("status").textContent = "Nie udało się przygotować paczki. " + error.message;
    }
  });
})();
