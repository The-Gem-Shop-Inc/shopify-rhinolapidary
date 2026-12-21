rhinoIntake('support', ($, form, text, fail) => {
  const machine = form.elements.machineKey, category = form.elements.category;
  const warning = answer => answer === 'YES' || answer === 'UNSURE';
  form.addEventListener('change', () => {
    $('[data-safety-warning]').hidden = !warning(form.elements.safetyConcern.value);
  });
  return {
    control: machine,
    populate(machines) {
      machine.replaceChildren(new Option('Not sure or not applicable', ''));
      for (const item of machines) machine.add(new Option(item.title, item.machineKey));
      machine.disabled = false;
    },
    capture() {
      const answer = form.elements.safetyConcern.value;
      if (!['YES','NO','UNSURE'].includes(answer)) return fail($('[data-form-error]'), 'Choose a safety answer.');
      const summary = form.elements.summary.value;
      const list = $('[data-review-list]');
      list.replaceChildren();
      const values = [
        ['Topic', form.closest('[data-support-preview]').dataset.kind === 'warranty'
          ? 'Warranty assistance' : category.selectedOptions[0]?.textContent],
        ['Machine', machine.value ? machine.selectedOptions[0]?.textContent : 'Not sure or not applicable'],
        ['Description', summary],
        ['Safety concern', {YES:'Yes', NO:'No', UNSURE:'Not sure'}[answer]]
      ];
      for (const [label, value] of values) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        list.append(dt, dd);
      }
      $('[data-review-warning]').hidden = !warning(answer);
      return {category: category.value, summary, safetyConcern: answer,
        ...(machine.value && !machine.disabled ? {machineKey: machine.value} : {})};
    },
    message({safetyConcern}) {
      $('[data-receipt-warning]').hidden = !warning(safetyConcern);
      return safetyConcern === 'YES' ? 'Your reported safety concern was recorded for private review.'
        : safetyConcern === 'UNSURE' ? 'Your uncertain safety concern was recorded for private review.'
        : 'Your request was recorded for private review.';
    }
  };
});
