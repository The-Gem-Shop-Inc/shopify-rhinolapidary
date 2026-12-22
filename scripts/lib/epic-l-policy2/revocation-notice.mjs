// Browser observation only. Successful revocation also requires independent transport and authority proof.
import translations from '../../../locales/en.default.json' with {type:'json'};
const {ended,uncertain}=translations.rhino.customer_service.guest;

export function confirmedEndNotice(page){
  if(!ended || !uncertain || ended===uncertain)throw Error('Ambiguous session notice');
  return page.locator('[data-guest-notice]').and(page.getByText(ended,{exact:true}));
}
