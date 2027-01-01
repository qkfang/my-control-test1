(() => {
  const form = document.getElementById('add-form');
  if (!form) return;
  form.noValidate = true;

  const LIMITS = { title: 80, nickname: 30, description: 300, story: 3000 };
  const LABELS = { title: 'title', nickname: 'nickname', description: 'short description', story: 'story' };
  const MAX_PHOTO = 5 * 1024 * 1024;
  const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  function setError(name, message) {
    const input = document.getElementById(name);
    let box = document.getElementById(`${name}-error`);
    const ids = (input.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== `${name}-error`);
    if (!message) {
      if (box) box.remove();
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', ids.join(' '));
      return;
    }
    if (!box) {
      box = document.createElement('p');
      box.className = 'error';
      box.id = `${name}-error`;
      document.getElementById(`${name}-hint`).after(box);
    }
    box.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', [...ids, `${name}-error`].join(' '));
  }

  function check() {
    const problems = {};
    for (const name of Object.keys(LIMITS)) {
      const text = form.elements[name].value.replace(/\r\n?/g, '\n').trim();
      if (!text) problems[name] = `Please fill in the ${LABELS[name]}.`;
      else if (Array.from(text).length > LIMITS[name]) {
        problems[name] = `The ${LABELS[name]} is too long. Please use at most ${LIMITS[name]} characters.`;
      }
    }
    const file = form.elements.photo.files[0];
    if (!file) problems.photo = 'Please choose a photo of your build.';
    else if (file.size > MAX_PHOTO) problems.photo = 'That photo is too big. Please choose one that is 5 MB or smaller.';
    else if (!TYPES.includes(file.type)) {
      problems.photo = 'That file is not a JPEG, PNG or WebP photo. Please choose a different one.';
    }
    return problems;
  }

  form.addEventListener('submit', (event) => {
    const problems = check();
    for (const name of [...Object.keys(LIMITS), 'photo']) setError(name, problems[name]);
    const first = [...Object.keys(LIMITS), 'photo'].find((name) => problems[name]);
    if (first) {
      event.preventDefault();
      document.getElementById(first).focus();
    }
  });
})();
