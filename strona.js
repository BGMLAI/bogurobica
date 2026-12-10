const detail = document.querySelector('#machine-detail');
const title = detail.querySelector('h2');
const image = detail.querySelector('img');
const caption = detail.querySelector('#detail-caption');
const viewport = detail.querySelector('.detail-viewport');
const machinePhoto = {src: 'robot-podstawa-80x30.webp', width: 2178, height: 924};
const packingPhoto = {src: 'transport-k909-uchwyt.webp?v=1440', width: 1440, height: 1080};
const views = {
  maszyna: {
    title: 'Rama na stanowisku', crop: [0, 0, machinePhoto.width, machinePhoto.height],
    alt: 'Dwa pionowe maszty, poprzeczka z głowicą i podwozie na kołach ustawionych do jazdy wzdłuż ściany.',
    caption: 'Przed pracą dwie proste belki rozsuwają się w głąb stanowiska. Stopki przenoszą nacisk na posadzkę. Stateczność ramy przy docisku na pełnej wysokości wymaga sprawdzenia na prototypie.'
  },
  transport: {
    title: 'Bogurobica po złożeniu', photo: packingPhoto, crop: [0, 0, packingPhoto.width, packingPhoto.height],
    alt: 'Bogurobica spięta w jeden pakiet. Widać uchwyt do noszenia i rączkę do ciągnięcia na własnych kołach.',
    caption: 'Dwa swobodnie obracające się koła trafiają do poprzecznych gniazd. Po uniesieniu wysuwanej rączki pakiet toczy się na tej parze, a koła z napędem są nad posadzką. Środkowy uchwyt służy do podnoszenia. Masa i wyważenie wymagają pomiaru na prototypie.'
  },
  glowica: {
    title: 'Wypinana poprzeczka', crop: [1341, 332, 234, 176],
    alt: 'Przyssawka i kamera na wózku poprzeczki.',
    caption: 'Poprzeczka z głowicą ma odłączać się od masztów jako osobny moduł. Na wózku widać kamerę i przyssawkę.'
  },
  panel: {
    title: 'Zdejmowany ekran', crop: [1546, 291, 230, 160],
    alt: 'Ekran na uchwycie przy prawym maszcie.',
    caption: 'Na stanowisku ekran mocuje się do masztu. Po złożeniu ma być zabezpieczony wewnątrz pakietu razem z głowicą i przewodami.'
  },
  podstawa: {
    title: 'Koło napędowe i stopka robocza', crop: [1404, 717, 335, 202],
    alt: 'Szare koło z sześcioma śrubami obręczy, napęd za kołem i wysunięta podpora oparta stopką o posadzkę.',
    caption: 'Szara opona pneumatyczna Kenda K909 ma około 20 cm średnicy. Na stanowisku cztery stopki przy końcach wysuniętych podpór przejmują ciężar ramy. Rozstaw stopek w modelu wynosi 1200 × 934 mm.'
  }
};
for (const trigger of document.querySelectorAll('[data-detail]')) {
  trigger.addEventListener('click', () => {
    const key = trigger.dataset.detail;
    const view = views[key];
    detail.dataset.view = key;
    title.textContent = view.title;
    const photo = view.photo || machinePhoto;
    image.setAttribute('src', photo.src);
    image.width = photo.width;
    image.height = photo.height;
    const [left, top, width, height] = view.crop;
    viewport.style.setProperty('--crop-ratio', width / height);
    viewport.style.setProperty('--crop-width', (photo.width / width * 100) + '%');
    viewport.style.setProperty('--crop-left', (-left / width * 100) + '%');
    viewport.style.setProperty('--crop-top', (-top / height * 100) + '%');
    image.alt = view.alt;
    caption.textContent = view.caption;
    detail.showModal();
  });
}
detail.addEventListener('click', event => {
  if (event.target !== detail) return;
  const rect = detail.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) detail.close();
});
function openLinkedDetails() {
  const section = document.getElementById(location.hash.slice(1));
  if (section instanceof HTMLDetailsElement) section.open = true;
}
openLinkedDetails();
window.addEventListener('hashchange', openLinkedDetails);
