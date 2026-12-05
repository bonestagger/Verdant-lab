import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServerAmySystemInstruction,
  normalizeAmyContents,
} from './amy';
import { createEngineState } from './greenhouseEngine';
import {
  createInitialDemoState,
  getDemoAmyReply,
  setDemoFault,
} from '../src/utils/demoSimulator';
import { getAmyThinkingStatus } from '../src/utils/greenhouseRules';

test('normalizeAmyContents keeps single hello turn valid and avoids duplication', () => {
  const turns = normalizeAmyContents(
    [{ role: 'user', text: 'hello' }],
    'hello',
  );
  assert.deepEqual(turns, [{ role: 'user', parts: [{ text: 'hello' }] }]);
});

test('normalizeAmyContents strips leading model turns after 10-message slice', () => {
  const turns = normalizeAmyContents(
    [
      { role: 'assistant', text: 'Older reply' },
      { role: 'user', text: 'How is my plant doing?' },
      { role: 'assistant', text: 'Your basil looks healthy.' },
      { role: 'user', text: 'hello' },
    ],
    'hello',
  );
  assert.equal(turns.length, 3);
  assert.equal(turns[0].role, 'user');
  assert.equal(turns[1].role, 'model');
  assert.equal(turns[2].role, 'user');
  assert.equal(turns[2].parts[0].text, 'hello');
});

test('normalizeAmyContents merges consecutive same-role turns from failed retries', () => {
  const turns = normalizeAmyContents(
    [
      { role: 'user', text: 'How is my plant doing?' },
      { role: 'assistant', text: 'Doing great!' },
      { role: 'user', text: 'hello' },
      { role: 'user', text: 'hello' },
    ],
    'hello',
  );
  assert.equal(turns.length, 3);
  assert.deepEqual(
    turns.map((t) => t.role),
    ['user', 'model', 'user'],
  );
  assert.equal(turns[2].parts[0].text, 'hello');

  const merged = normalizeAmyContents(
    [
      { role: 'user', text: 'first unanswered' },
      { role: 'user', text: 'hello' },
    ],
    'hello',
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].role, 'user');
  assert.equal(merged[0].parts[0].text, 'first unanswered\n\nhello');
});

test('buildServerAmySystemInstruction covers common phrases and polite misunderstanding replies', () => {
  const state = createEngineState();
  const prompt = buildServerAmySystemInstruction({
    state,
    member: {
      uid: 'uid-owner',
      email: 'sidhantminda@gmail.com',
      name: 'Sidhant',
      firstName: 'Sidhant',
      role: 'owner',
      photoUrl: null,
      token: 'tok',
    },
    plantName: 'Basil',
    activeStageName: null,
    voiceMode: false,
  });
  assert.ok(prompt.includes('CONVERSATION & COMMON PHRASES'));
  assert.ok(prompt.includes("I'm sorry, I couldn't quite understand that"));
  assert.ok(prompt.includes('Sidhant'));
});

test('getDemoAmyReply handles common phrases, incomplete questions, and lockout help', () => {
  const demo = createInitialDemoState();

  assert.ok(
    getDemoAmyReply({
      question: 'hi',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes("Hi! I'm Amy"),
  );

  assert.ok(
    getDemoAmyReply({
      question: 'how are you?',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes("I'm doing great"),
  );

  assert.ok(
    getDemoAmyReply({
      question: 'who are you',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes("I'm Amy"),
  );

  assert.ok(
    getDemoAmyReply({
      question: 'thanks Amy!',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes("You're welcome"),
  );

  assert.ok(
    getDemoAmyReply({
      question: 'ok cool',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes("I'm sorry, I couldn't understand that") ||
      getDemoAmyReply({
        question: 'ok',
        telemetry: demo.telemetry,
        settings: demo.settings,
        plantName: 'Basil',
        voiceMode: false,
      }).includes('Awesome!'),
  );

  assert.ok(
    getDemoAmyReply({
      question: 'bye',
      telemetry: demo.telemetry,
      settings: demo.settings,
      plantName: 'Basil',
      voiceMode: false,
    }).includes('See you later'),
  );

  // Incomplete / unclear prompt returns friendly misunderstanding reply
  const incomplete = getDemoAmyReply({
    question: 'what about the...',
    telemetry: demo.telemetry,
    settings: demo.settings,
    plantName: 'Basil',
    voiceMode: false,
  });
  assert.ok(incomplete.startsWith("I'm sorry, I couldn't understand that."));

  // During active safety lockout, 'help' explains the lockout instead of generic intro
  const locked = setDemoFault(demo, 'no_effect').nextState;
  const lockedHelp = getDemoAmyReply({
    question: 'help',
    telemetry: locked.telemetry,
    settings: locked.settings,
    plantName: 'Basil',
    voiceMode: false,
  });
  assert.ok(lockedHelp.includes('safety lockout'));
});

test('getAmyThinkingStatus adapts circumstantially to the user query', () => {
  assert.equal(getAmyThinkingStatus('hi'), 'Amy is typing a reply...');
  assert.equal(getAmyThinkingStatus('thanks Amy!'), 'Amy is typing a reply...');
  assert.equal(
    getAmyThinkingStatus('Should I water now?'),
    'Amy is checking soil moisture and water tank...',
  );
  assert.equal(
    getAmyThinkingStatus('When is the next fertiliser dose?'),
    'Amy is checking fertiliser schedule and tank...',
  );
  assert.equal(
    getAmyThinkingStatus('Is my grow light on?'),
    'Amy is checking light levels and grow light...',
  );
  assert.equal(
    getAmyThinkingStatus('Why is the lid open?'),
    'Amy is checking temperature, humidity, and lid...',
  );
  assert.equal(
    getAmyThinkingStatus('Explain my settings'),
    'Amy is reviewing your greenhouse settings...',
  );
  assert.equal(
    getAmyThinkingStatus('How is my plant doing?'),
    'Amy is checking your plant and live sensors...',
  );
  assert.equal(
    getAmyThinkingStatus('Why is there a safety lockout?'),
    'Amy is checking the safety status...',
  );
  assert.equal(
    getAmyThinkingStatus('Which GPIO pin is the relay?'),
    'Amy is checking ESP32 status and wiring...',
  );
  assert.equal(
    getAmyThinkingStatus('what about the...'),
    'Amy is thinking...',
  );
});
