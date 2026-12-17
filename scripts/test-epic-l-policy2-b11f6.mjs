import test from 'node:test';
import {acceptCustomerJourney} from './lib/epic-l-policy2/f6-acceptance.mjs';
test('F6 full local customer journey with exact receipt, retry, quarantine, privacy and responsive acceptance',{timeout:240000},t=>acceptCustomerJourney(t));
