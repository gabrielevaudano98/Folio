// PlantUML → Mermaid subset (#465): what translates, and what is reported instead of guessed.
import assert from 'node:assert/strict';
import { plantumlToMermaid, plantumlKind } from '../src/renderer/board-plantuml.js';
import { parseMermaid } from '../src/renderer/board-mermaid.js';
import { parseUml, umlKind } from '../src/renderer/board-mermaid-uml.js';

const seq = '@startuml\ntitle Login\nactor User\nparticipant "Web App" as Web\nUser -> Web: open\nWeb --> User: page\nalt ok\n  User -> Web: submit\nelse bad\n  Web -> User: error\nend\nnote over User, Web: secret\nactivate Web\n@enduml';
let r = plantumlToMermaid(seq);
assert.equal(r.kind, 'sequence');
assert.match(r.text, /^sequenceDiagram/);
assert.match(r.text, /participant Web as Web App/);
assert.match(r.text, /User->>Web: open/);
assert.match(r.text, /Web-->>User: page/);
assert.match(r.text, /alt ok[\s\S]*else bad[\s\S]*end/);
assert.equal(r.report.length, 1, 'activate is reported, not guessed');
assert.equal(umlKind(r.text), 'sequenceDiagram'); assert.ok(parseUml(r.text).nodes.length >= 2, 'the Mermaid importer reads it');

r = plantumlToMermaid('@startuml\nclass Animal {\n  +name: String\n  +eat()\n}\nclass Dog\ninterface Pet\nAnimal <|-- Dog\nDog ..|> Pet : is\nskinparam monochrome true\n@enduml');
assert.equal(r.kind, 'class'); assert.match(r.text, /^classDiagram/);
assert.match(r.text, /Animal <\|-- Dog/); assert.match(r.text, /Dog \.\.\|> Pet : is/);
assert.deepEqual(r.report.map((x) => x.text), ['skinparam monochrome true'], 'skinparam is reported');
assert.equal(umlKind(r.text), 'classDiagram'); assert.ok(parseUml(r.text).nodes.length >= 3);

r = plantumlToMermaid('@startuml\n[*] --> Idle\nstate "Waiting for input" as Wait\nIdle --> Wait : start\nWait --> [*]\n@enduml');
assert.equal(r.kind, 'state'); assert.match(r.text, /^stateDiagram-v2/); assert.match(r.text, /Idle --> Wait: start/);
assert.equal(r.report.length, 0); assert.ok(parseUml(r.text).edges.length >= 3);

r = plantumlToMermaid('@startuml\ncomponent Web\ndatabase "Main DB" as DB\n[Web] --> DB : sql\nWeb ..> Cache\n@enduml');
assert.equal(r.kind, 'flow'); assert.match(r.text, /^flowchart LR/);
const f = parseMermaid(r.text); assert.ok(f.nodes.length >= 3 && f.edges.length === 2, `components and arrows arrive (${f.nodes.length} nodes, ${f.edges.length} edges)`);

r = plantumlToMermaid('@startuml\nstart\n:step;\nstop\n@enduml');
assert.equal(r.kind, null); assert.equal(r.text, ''); assert.ok(r.report.length >= 1, 'an activity diagram is refused with a reason');
r = plantumlToMermaid('@startuml\nstart\n:Login;\nif (ok?) then (yes)\n  :home;\nendif\n-> done;\nstop\n@enduml');
assert.equal(r.kind, null, 'an activity diagram with arrows is still refused');
r = plantumlToMermaid('@startuml\n(*) --> "First Activity"\n"First Activity" --> (*)\n@enduml');
assert.equal(r.kind, null, 'the legacy activity syntax is refused');
r = plantumlToMermaid('@startuml\nactor Customer\nusecase "Pay bill" as UC1\n(Login) as L\nCustomer --> UC1\nCustomer --> L : needs\n@enduml');
assert.equal(r.kind, 'flow', 'a use-case diagram, with and without the usecase keyword'); assert.equal(parseMermaid(r.text).edges.length, 2);
r = plantumlToMermaid('@startuml\nactor User\ndatabase DB\nUser -> DB: query\nDB --> User: rows\n@enduml');
assert.equal(r.kind, 'sequence', 'a database participant does not make a sequence diagram a flowchart');
r = plantumlToMermaid('@startuml\nclass "Foo Bar" as FB <<entity>>\nclass B\nFB --> B\n@enduml');
assert.equal(r.report.length, 2, 'a dropped display name and stereotype are reported');
assert.equal(plantumlKind('@startuml\nmindmap\n* a\n@enduml'), null);
console.log('board plantuml: ok');
{
  const b = plantumlToMermaid("@startuml\n/' class Hidden\n'/\nA -> B: hi\n@enduml");
  assert.equal(b.kind, 'sequence'); assert.ok(!/Hidden/.test(b.text), 'block comments are ignored');
  const u = plantumlToMermaid('@startuml\nA -> B: hi\nnote over A\n  open\n@enduml');
  assert.ok(u.report.some((x) => /end note/.test(x.reason)), 'an unterminated note is reported');
}
{
  let r = plantumlToMermaid('@startuml\nA -> B: [*]\n@enduml'); assert.equal(r.kind, 'sequence', 'a [*] in message text is not a state marker');
  r = plantumlToMermaid("@startuml\n/'\nclass Hidden\n'/\nA -> B: hi\n@enduml"); assert.equal(r.kind, 'sequence');
  r = plantumlToMermaid('@startuml\nstart -> Bob: hi\n@enduml'); assert.equal(r.kind, 'sequence', 'start can be a participant name');
  r = plantumlToMermaid('@startuml\ncomponent "a.b"\ncomponent n_a_b\n[a.b] --> n_a_b\n@enduml');
  assert.equal(parseMermaid(r.text).nodes.length, 2, 'names that normalise alike stay two nodes'); assert.equal(parseMermaid(r.text).edges.length, 1);
  r = plantumlToMermaid('@startuml\ncomponent A\ncomponent B\nA -- B\nA .. B\n@enduml'); assert.ok(/A --- B/.test(r.text) && /A -\.- B/.test(r.text), 'links without a head stay headless');
  r = plantumlToMermaid('@startuml\npackage P {\ncomponent A\n}\n@enduml'); assert.ok(r.report.some((x) => /container/.test(x.reason)), 'a flattened container is reported');
}
{
  let r = plantumlToMermaid('@startuml\ncomponent "Service" as A\ncomponent "A" as B\nA --> B\n@enduml');
  const p = parseMermaid(r.text); assert.equal(p.nodes.length, 2); assert.notEqual(p.edges[0].from, p.edges[0].to, 'an alias is not replaced by a display name');
  r = plantumlToMermaid('@startuml\ncomponent end_\ncomponent end\nend --> end_\n@enduml'); { const q = parseMermaid(r.text); assert.equal(q.nodes.length, 2, 'a node named end stays apart'); assert.notEqual(q.edges[0].from, q.edges[0].to); }
  r = plantumlToMermaid('@startuml\ncomponent Foo\ncomponent "Bar" as Foo\n@enduml'); assert.equal(parseMermaid(r.text).nodes.length, 2, 'an alias is its own node even when a display name matches it');
}
