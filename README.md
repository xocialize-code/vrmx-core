# VRMX Core (`@xocialize/vrmxa-core`)

> **Moved, 2026-12-02.** This is `vrmx-core`, the reference library for the VRMX formats, kept in the VRMX folder
> beside `vrmx-specification` and `vrmx-engine`. It was copied with its history from
> [xocialize-code/vrmxa-core](https://github.com/xocialize-code/vrmxa-core) at `d946d1c`, which stays as it was.
> Only the repository's name changed: the package (`@xocialize/vrmxa-core`), its exports and the `vrmxa` command keep
> their names, because the engine, the apps and files already written use them.

The VRMXA reference library (PRD §21, phases 0 to 2; REF-1). Its file layer reads, writes
and checks **`.vrmxa` characters** (bundle version 5, and versions 2 to 4 brought forward) and
**`.vrmxw` items** (item format version 1). It is plain JavaScript that runs in a browser and in
Node, separate from the app's screens. A command-line tool runs it directly for agents (MCP-10).

Since phase 2 it also **applies the edit document** (`EDITS.md` version 7) to Spec: live in three.js,
and written into a VRM 1.0 (`avatar.vrm`), with the edited body measured (`src/edit/`, below).

Since phase 4 it **brings dressed VRMs in as items** (0.x converted on a copy, pieces grouped and classified, each
group moved onto Spec by its bones and written with the source's licence and origin: `src/import/`) and **edits
items** on the one writer, with states, tags, the licence block, revisions, and a plain model made wearable in four
steps (`src/item/`).

Since phase 3 it **runs the closet protocol** (`CLOSET.md` §5) and fits worn items, writing them into
`avatar.vrm` in their states, with their springs and colliders (`src/closet/`, below).

Since phase 5 it **fits tops, bottoms, one-pieces and coats by Spec-fit** (`FITTING.md` §5): each garment
vertex keeps its place around the body and its distance from the skin on any body made on the Body page or
measured from another file, in layer order, morph targets carried, with `FITTING.md` §8's checks as tests and
on the command line (`src/fit/`, below). The importer brings garments onto Spec the same way (§7). Shoes,
socks, gloves and accessories stay on their bones; hair on the head.

Since phase 6 it **brings motion in, checks and corrects clips, and builds animation sets** (VRMXA §8;
`src/anim/`, below): `.vrma` read and written as normalized pose data, `.bvh` and Mixamo `.fbx` converted, the
clip checker listing each problem with its numbers and its tool, corrections kept apart from the clip they
correct, sets and slots chosen by what is worn, and the operations on a character's bundle, checked before
they write.

Since phase 7 it **keeps who a character is and what may be done with it** (VRMXA §5.3, §9, §10, §11; `src/character/`,
`src/voice/`, `src/persona/`, below): the character's details edited in avatar.vrm's own meta and carried into every
avatar.vrm drawn after, a new character starting with nothing allowed, permissions never looser than the worn pieces
allow; whose each piece is and what it allows, the questions to ask before wearing one, credits; a plain VRM and a copy to
share that leave out what may not be passed on; voices with their clips, licences and recorded consent; the core persona,
character cards in and out, and no memory in a bundle, ever.

Status: 0.1.0, private, written 2026-11-16 against `VRMXA-base-draft.md` 0.26,
`VRMXW-base-draft.md` 0.10, `CLOSET.md` 0.4 and `EDITS.md` version 7; the closet (phase 3) against
`VRMXA-base-draft.md` 0.28, `VRMXW-base-draft.md` 0.11 and `CLOSET.md` 0.5; Spec-fit (phase 5, 2026-11-17)
against `FITTING.md` 0.2, `VRMXW-base-draft.md` 0.14, `CLOSET.md` 0.6 and `VRMXA-base-draft.md` 0.30.

## What was verified, and how

| Claim | How it was checked |
|---|---|
| The measurer reproduces `spec.measurements.json` exactly from `spec.vrm` (apart from `source`) | `test/measure.test.mjs`, in Node and in Chrome |
| Writing is repeatable: the same content gives the same bytes | every fixture regenerated and compared byte for byte (`test/fixtures.test.mjs`); a fresh `character.sqlite` gives the same SHA-256 in Node and in Chrome |
| Read then write gives the same bytes | every item and character fixture, packed and through the open form (`test/vrmxw.test.mjs`, `test/vrmxa.test.mjs`), and through `vrmxa unpack` then `vrmxa pack` (`test/cli.test.mjs`) |
| Toon materials, textures, springs and colliders survive the item writer | `test/item-writer.test.mjs` on items cut from a dressed Spec |
| Items' humanoid joints are bound where Spec binds them | the bind check against `spec.vrm` (`test/item-writer.test.mjs`, `test/checker.test.mjs`) |
| The checker refuses hostile files for the right reason and never throws | the hostile fixtures; 500 corrupted ZIPs, 300 corrupted models, 100 corrupted databases, 300 corrupted fixtures (`test/zip`, `glb`, `database`, `checker`) |
| It runs in a browser | `scripts/browser-check.html`: 17 checks, all passing in the app's built-in browser (Chrome 156), using the same modules and the Node-written fixtures |

The edit library (phase 2):

| Claim | How it was checked |
|---|---|
| The edit document keeps what it doesn't apply: unknown keys stay, values are clamped only when applied, a newer version is refused whole | `test/edit-document.test.mjs` |
| The edited body measures as FITTING.md §4.3 says: Height +1 gives a stature of 176.7 cm, Waist Size +1 a waist of 53.2 cm, no edits Spec's published measurements | `test/edit-bake.test.mjs` (measureEdits) |
| The body bake moves the head 12 % higher at Height +1, keeps every bone at scale 1 and the feet on the ground | `test/edit-bake.test.mjs` |
| The live view puts every humanoid bone where the bake writes it (within 0.1 mm) | `test/edit-live.test.mjs`, on Spec's skeleton as three.js objects |
| Face shapes move the face mesh; different iris colours split the iris per eye; the blush is a primitive of the face mesh (its own blended material, the skin left unpainted), and a state's blush a colour bind on its expression; colours multiply the materials | `test/edit-bake.test.mjs` |
| A worn item's fine-tuned textures (VRMXA §6.5, D46, `appearance/tuned/textures.json`) are read, checked (the item in the closet, its licence allowing modification, declared targets, the pictures there; a target flattened on another revision is reported) and kept on save; applying `baked` when `avatar.vrm` is written waits for the editor that makes them | `test/textures.test.mjs` |
| Drawn hair kept as a hair piece passes the item checker with the bind check against Spec; a merged piece brings its springs and colliders, its bones matched by humanoid role; the hair colour is Overlay per channel | `test/edit-bake.test.mjs` |
| A character saved with edits, a hair piece, `avatar.vrm` and measurements reads back with identical edits and no warning | `test/edit-bake.test.mjs`; the app's `tests/character.test.js` through the app's own store |
| The baked `avatar.vrm` loads in three-vrm and shows the edits | by eye, in the app (Chrome) and in the Mac app (WebKit), 2026-11-16 |
| `vrmxa edits`, `apply-edits` and `bake` | `test/edit-cli.test.mjs` |

The closet (phase 3):

| Claim | How it was checked |
|---|---|
| Every operation of `CLOSET.md` §5 keeps C1 to C5 and C7, and is all or nothing | `test/closet.test.mjs`: after each step the bundle is written and checked; refused steps leave it byte for byte as it was |
| An app that can't fit is refused the seven look-changing operations of §7 and allowed the rest | `test/closet.test.mjs` |
| A change that leaves the look alone keeps `avatar.vrm` current; one that changes it is reported stale until redrawn | `test/closet.test.mjs` |
| No change on Spec: a worn item in `avatar.vrm` is where its model puts it (under 1 µm) | `test/closet-fit.test.mjs` |
| Bones: a top rises with the chest at Height +1, a hat with the head and takes the head's size (VRMX-W §5.4 rule 2: every vertex as far from the head's bone as it was, times what the head grew by; until 2026-12-08 `avatar.vrm` kept a pinned mesh the size it was made, where the live view scaled it; now the two agree: glasses 214.2, 158.3 and 208.6 mm wide and a beanie 248.3, 183.5 and 241.8 at Head Size +1, −1 and Height +1 in the file and in the Avatar Editor's view. The change reaches every mesh that hangs under a bone without a skin, which is pinned items alone: a worn item's meshes are all skinned, VRMX-W §5.3, and Spec's are); shoes raise every bone by their lift; states place a pinned item; fine-tuning is written into `avatar.vrm` and never into the item; inner layers first | `test/closet-fit.test.mjs` |
| The live view's fine-tuning equals the bake's | `test/closet-fit.test.mjs` (the formula on the marked centre against the baked vertices); `test/head-follow.test.mjs` (with a turn, on a reshaped head: the hair's fine-tuning written after its head follow, normals turned) |
| The hair piece follows the head's shape (VRMXW §7 `head`): on Spec with Face Shape's round head, Width, Depth and Forehead at +1, a cap made 4 mm off the scalp stays within 1.5 mm of 4 mm off the new scalp; its chain joints go where the field takes them, its skin binds it at rest, its collider moves and grows; without a head edit it is written as it was; the live view puts every vertex, joint and the collider where `avatar.vrm` has them, and back. The measured head scan (`measuredHeadField`) moves it within 2 mm of the sliders' own field | `test/head-follow.test.mjs`; on two real hairstyles over 13 head edits, near-scalp hair under the skin went from up to 63 % to under 1 % (vrmx-studio `Docs/plans/AVATAR-EDITOR-SPIKE-1-HAIR-FIT.md`) |
| `full.vrmxa` redrawn: `avatar.of.closet` is the real hash, no stale warning; springs, colliders and licences carried | `test/closet-fit.test.mjs`; in three-vrm in a browser the saved ribbon swings up to 16.5 cm from rest |
| `vrmxa closet` runs each operation from the command line | `test/closet-cli.test.mjs` |

The importer and the item editor (phase 4):

| Claim | How it was checked |
|---|---|
| A donor in shoes: the lift is measured to 0.2 mm, every item lands where the flat donor's does (under 10 µm), shoes record it | `test/import.test.mjs`, on the dressed Spec raised 25 mm |
| Barefoot measuring (FITTING.md §11 q4): Spec raised 31.3 mm measures Spec's heights with `lengths.lift` 0.0313; a body standing on the floor keeps its heights; Spec unchanged | `test/measure.test.mjs` |
| A Spec-fitted garment takes the body's weights in `avatar.vrm` (bust bones included), the item file unchanged; with the stage's lowered arms the fuller bust stays inside the sample top (0.00 %, 4.61 % with its own weights) | `test/spec-fit-weights.test.mjs` |
| Every imported item is valid against Spec (bind matrices), keeps MToon and springs, carries the source's licence, file, hash and listing | `test/import.test.mjs`; Elena (5 items, 21 hair springs, lift 31.3 mm) and a VRoid 0.x dataset model when they are on the machine |
| A 0.x is converted on a copy: the file's bytes and hash unchanged, vertices back where the 1.0 original had them (under 1 µm), MToon, springs, thumbs | `test/import.test.mjs`, a 0.x made from the dressed Spec |
| Nothing comes in unseen; a change sends a group back to waiting; the body is never grouped; an import resumes only against its own file | `test/import.test.mjs` |
| The place in the model equals the formula the stage uses (under 10 µm) | `test/import.test.mjs` |
| `vrmxa import` lists, refuses to write without `--approve`, writes items, the import and its record, and puts them on a character | `test/import.test.mjs` |
| Item edits are checked and leave the item valid; a pinned item re-pinned stays where it was; saving is the next revision and refuses an invalid item | `test/item-edit.test.mjs` |
| Four steps: a plain cylinder is placed from Spec's hips to its shoulders (under 2 mm), bound mostly to the torso, valid; a hat pins to the head | `test/item-edit.test.mjs` |
| What the head carries is moved centre to centre and scaled by k, the bones unscaled, still bound where Spec binds | `test/import.test.mjs` |
| Outfit recipes: all 21 presets check clean; the first generator's garments go to recipes and back unchanged; hem heights match the hems measured on 36 sets of its garments on Spec (shell within 8 mm, loose tops 20 mm; skirts, dresses and robes to 1 mm once the first generator's lathe weights, which summed to less than 1 below the knee and lowered those hems up to 66 mm, are accounted for); the reader adapter raises its triggers and, on 30 replies from Mage-VL through Gaea, finds 97 of 110 garments by family | `test/outfit.test.mjs`, with `test/data/outfit-step2-truth.json` |
| Outfit builders: the body read from Spec matches the first clothing generator's three.js reading of it (counts, hashes of the triangles and welds, joints, 32 sampled vertices); 74 garments (the 21 presets, step 2 truth garments, and ones using pleats, ruffles, puff, bell and an under-garment flare) are compared with its rest meshes part by part (vertex and triangle counts, a hash of the triangles, bounds, 16 sampled vertices per part to 1 µm, the covered skin; every vertex was compared once against a full dump, worst 0.2 µm): 54 of their 91 parts are its meshes still, and 37 are builder 3's own, each checked to have left it and for its named reason (26 swept skirts and panels, 6 shells with an open front, 2 with straps, 3 headbands; a swept part with the generator's columns keeps its rings' heights, its UVs and its weights, and a garment whose shell is the generator's still covers the skin it covered); our weights sum to 1, so a skirt's lowest point is its recipe's hem height; our own pointed hat has the brim and crown its values say | `test/outfit-build.test.mjs`, with `test/data/outfit-build-parity.json` |
| Outfit items: all 21 presets written as items pass `checkItem` with no findings; each model, skinned by its own skeleton, is the garment as built, and posed (seven bones turned) it bends as the garment does on Spec's own skin, to 10 µm; weights sum to 1 on humanoid joints only; the recipe kept in the item builds the same garment again; an outfit's apron and robe clear its widest skirt; shoes record the sole's depth as `fit.lift` | `test/outfit-item.test.mjs` |
| Outfit texture bake: on all 21 presets no texel stands for two places on the cloth more than 2 cm apart; trim covers the hems of a jacket, a hat and a hoodie and the cloth away from them keeps its base colour; the PNG decodes to the bake's pixels; a plaid hoodie bakes to the same bytes every time (sha256 pinned), and a skirt's plaid, a lathe, as before bake 4; a pattern's repeat is the size asked on the cloth as built (bake 4: a dot on a T-shirt, trousers and a jacket is 1.05 to 1.07 times the area asked at the middle, 0.99 to 1.15 between the quartiles; laid at the skin under the cloth, as until then, 1.25, 1.42 and 1.90, a jacket's from 1.3 to 3.0), read back on the part's own surface; a knit or dots on a sweatshirt bake into a texture sized on the cloth (1024 × 256 for 512 × 256) and a knit keeps its contrast, where plaid, denim and camouflage, and the trousers' own denim, keep their size; a patterned jacket bakes to the same texture over a T-shirt as alone; a baked item's materials, one per part, take the texture as base and shade; a lined item (the robe, the witch hat) is one-sided, each part followed by its lining, the same positions with normals turned and triangles wound the other way, in the lining colour | `test/outfit-bake.test.mjs`, `test/outfit-item.test.mjs` |
| Painted details (bake version 3): every part's distance from each of its named edges (a lathe's trim is the least of them; a shell's are measured on its cloth; `edgesOf` says the same without building), with positions, UVs, weights and trim unchanged; a band along an edge as wide on the cloth as the look asks, on loose cloth and on a reshaped body (a jacket's 20 mm band: 19.9 mm on average, within 2 mm all along; on the skin's distance it was 21 to 40); a strap top's armhole is its cuff edge all round; details on a reshaped body sit by that body's frame; a button strip with whole buttons clear of the trim, two rows of buttons, a zip in two tones, lacing with eyelets down the bodice; along the wearer's left edge of an open front, under the lapels; a belt round the waist with a buckle at a closed front, under the top of a skirt or trousers; a bow under the neckline; a dress's buttons and belt across its bodice and its skirt; trim on named edges only; stripes inside a wide band or just past a narrow one; a kept recipe's `placket` read as buttons; nine looks pinned by sha256, three of them on lathe parts (the four that moved with builder 3's shapes read the same in a browser's page and in the Mac app's) | `test/outfit-details.test.mjs` |
| Adaptive recipes (FITTING.md §5.8, VRMX-W W37): a garment built on a reshaped body (three bodies, seven garments) keeps the vertices, triangles and UVs it has on Spec, a shell its weights too, and on Spec itself is the plain build bit for bit; worn on Spec a recipe item is fitted by its recipe and left as it is; at Slender +1, Waist −1 the T-shirt under the skirt goes 0 % through it built again (19.7 % by Spec-fit, 198 shirt vertices under it), and on a thin and a heavy body every layer of two outfits of three stays under the one over it, the inner cloth's normals read as they are; the rebuilt cloth, skinned back from Spec's bind space through the weights written with it, is within 10 µm of where it was built; a lined robe's lining takes the cloth's place with its normals turned; an item made by another builder, or whose model its recipe doesn't build, or fitted without Spec's glTF, takes Spec-fit; `drawAvatar` builds it again | `test/outfit-adaptive.test.mjs` |
| Collars and cuffs: the four values are optional, so a recipe without them is the recipe it was and builds what it built (checked on 21 presets and four variants by hash before and after); a stand collar and a band cuff are the skin past the shell's edge, joined to it vertex for vertex (50 to 81 shared vertices, no gap); a flat or round collar and a turned-back cuff are the shell's own cloth folded at its edge, 0.8 mm off it at the fold and outside it everywhere; a band's free edge is the garment's `neck` or `cuff` edge and the shell's takes no trim; a band cuff takes the sleeve's last stretch (the sleeve ends within 2 mm of where it did); a stand collar's top is level within 9 mm (it dips at the front); a turned band's free edge is smoothed along its own line, since a width measured on the skin wanders on cloth that grew unevenly (the vertex farthest off the line between its neighbours: 4.8 to 10.4 mm before on five cases, 2.4 to 5.4 mm after, no triangle turned over, a flat collar's points left sharp); built on three reshaped bodies a band keeps its vertices, triangles, UVs, joints and its join; worn over another garment it is laid again on the moved cloth; an item with them passes `checkItem`, keeps its recipe, builds again the same and is fitted by its recipe on a reshaped body; a band takes its own colour as a flat material or a texture, with the trim and lines of its own edge; an item whose parts are all flat, flat cloth under painted bands, or all painted keeps one texture a painted part and, built again on a reshaped body, each part's place on its own primitive; a bow is painted across a collar turned over the cloth as well as on the cloth (the collar hid its upper half), and not on a stand collar or a cuff; six bakes pinned by sha256 (the five an item would hold read the same in a browser's page and in the Mac app's) | `test/outfit-bands.test.mjs` |
| Frills and a petticoat: `frill` and `petticoat` are optional values from 0 to 1 on a dress and a skirt (`frill` on an apron too), so a recipe without them is the recipe it was and builds what it built (the same 21 presets and variants by hash); a frill is a gathered strip from the hem, 2 to 8 cm deep, and a petticoat an under-skirt showing 1.5 to 6 cm below the hem or below the frill, each a part of its own after the bands (`HANG_NAMES`), hung from the skirt's sweep carried on under its hem: on the hem's line (0.00 mm off it), tucked 2 mm above it behind the cloth, as deep as asked within the folds' take-up, every column the same cloth length so the lower edge scallops, the petticoat 3 mm behind the frill and nowhere through it; the folds are counted from the values alone (28 on a short straight skirt, 72 at the middle, 120 on a long full one), so vertices, triangles and UVs are the same on four reshaped bodies; a floor-length skirt's strips are shortened to end 8 mm above the floor; worn over another garment they follow the hem where it was pushed and are cleared on their own; a robe over a frilled apron over a dress clears the folds' crests (7 vertices came through by up to 3.3 mm when it cleared the surface between them); the shade of the folds is painted (toon shading leaves them flat from the front), so a garment with either always has a painted part; a frill takes the hem's trim along its scalloped edge and the skirt's hem takes none; a petticoat has no trim; own colours `colors.frill` and `colors.petticoat`; an item with them passes `checkItem`, keeps its recipe, builds again the same and is fitted by its recipe on a reshaped body; two bakes pinned by sha256 (the same bytes in a browser's page and in the Mac app's; the frill's moved with builder 3's skirt and was read there again) | `test/outfit-frills.test.mjs` |
| A hood: `hood` (`none`, `down`) and `hoodSize` (0 to 1) are optional values on a top with shoulders (`top/regular`, `top/loose`), so a recipe without them is the recipe it was and builds what it built (the same 21 presets and variants by hash). A hood worn down is a part of its own after the bands (`hood`), one sheet of 49 columns by 18 rows whose size, triangles and UVs go by the values alone: sewn under the neck edge (its first row 2.9 to 3.6 mm from the cloth on all five necklines, shallow and deep, at three sizes), up the inside to a rim standing 4.8 to 7.8 cm above the seam and 4 to 6.5 cm behind it, over the rim, and down to a roll round the neck at the sides and a pouch 16 to 27 cm down the back, no wider than the shoulders; nothing of its outside under the cloth, nothing in the skin (4 mm off it at least); its two sides within 4.6 mm of each other; its faces outward on the pouch and toward the neck inside the rim; a garment with a hood builds no collar, and its neck edge is the hood's rim (`edges.neck`, 0 along the rim's top); the same vertices, triangles and UVs on four reshaped bodies, sewn on there too; with the head turned 50° or tipped 30° the neckline moves by up to 23.5 mm and the seam stays on it (the seam turns with the neck, less up to the rim, and from the rim on no vertex is weighted to the neck or the head); worn over another garment it goes where its cloth was pushed (by up to 54 mm) and stays sewn; a jacket or a robe over it is built as over the same top without a hood (`part.out`), so the hood stays outside it, with 195 to 277 of its outside's 539 vertices inside the outer cloth by up to 17 mm (the pouch shows smaller); own colour `colors.hood`; a lined garment's hood has the lining's colour painted inside its rim (`part.inside`), otherwise a hood in flat cloth is flat; its trim follows the rim; a part's bake worn over something equals its bake alone; an item with one passes `checkItem`, keeps its recipe, builds again the same and is fitted by its recipe on a reshaped body, alone and under a jacket; one bake pinned by sha256 (the same bytes in a browser's page and in the Mac app's) | `test/outfit-hood.test.mjs` |
| Builder 3 (`OUTFIT_BUILDER_VERSION`, 2026-12-08), five shapes put right, each measured on builder 2 first: an open front (jacket, robe at 0.3, 0.6, 1) climbs to its neckline on the front of the body without turning back toward the middle (it did once by 9 mm at 0.6, and six times and by 38 mm at 1, with 39 mm of its edge running sideways) and a wide one meets the neck's edge beside the neck, above the shoulder line (it was 68 mm out, 29 mm in front); a strap top's straps cross the shoulder 22 to 42 mm wide with four necklines, shallow and deep (the Tank Top had no cloth at one slice of the shoulder and 12 mm at the next); a skirt's rings, which take the body's reach from points all over its skin and each over its own band of height, are uneven by 0.4 mm rms against 2.3 (the worst column 2 to 3 mm out of line against 7), the top one 7 to 13 mm off the body all the way round (1.8 to 16.9), and a swept part's surface faces away from the body everywhere, alone and under other garments, on Spec and two reshaped bodies (14 of a skirt's normals faced in under a robe on the thin body, which the layer measure read as the robe through it); pushed out over another garment, a seam's two sides move as one and keep one normal (1453 pairs in six outfits: none open, where up to 38 of a part's 161 came apart by up to 6.3 mm with normals up to 162° apart) and no normal changes side; a skirt's own seam shades as one surface (its two columns' normals were 5 to 17° apart); every pleat gets the same columns, a multiple of four (6 pleats 72 columns in all, 12 pleats 48, 20 pleats 80, 24 pleats 96; 2, 4, 8 and 16 keep 64; a number of pleats that is not whole is taken as the nearest that is), with a fold on each pleat's edge, and a hem's wave is four columns to a wave, so 16 even waves round a skirt and a whole number to a pleat (44 were asked of 64 columns, which drew 20 of uneven width); a headband's frill has 16 scallops, all alike (about 19, uneven). Left as they are: the wave of a top's own hem (`ruffle` on a shell), which the skin's vertices are too few to draw, so it reads as a slightly uneven flare; and where a shell is pushed out over another garment a few of its triangles turn over, at an edge of the cloth under it or in a cleft of the body (5 to 28 of a shell's 1200 to 3600, 161 in ten outfits; builder 2 had 177, 30 of them on skirts, which have none now; builder 4 has 113), counted by a test so that it does not grow. Read in three engines (25 outfits built by the Item Designer's own commands: the seven changed presets, pleats, waves, strap and open-front variants, four layered outfits, six painted looks; 46 parts, 33 of them painted): Node and a browser's page give the same bits in every position, normal, triangle and bake; the Mac app's page gives the same triangles and bakes, the same bits on 39 parts, and on 7 (five shells, two of them built twice: the robe's alone, with a zip painted on and pushed out over a skirt; the trousers' alone and under a jacket; leggings; a sweatshirt) one to eight numbers that differ: each the x of a position or of a normal at a vertex on the body's centre line, where it should be nothing and is under 2e-8 in both engines (2e-10 m for a position), and the two engines' values are within 2e-14 of each other (six of the seven read number by number, 27 numbers in all; the trousers are a shell builder 3 did not touch). 14 of the 21 presets build the model builder 2 built, byte for byte (beanie, boots, crop top, gloves, hoodie, leggings, long sleeve, trousers, shirt, shoes, shorts, socks, T-shirt, witch hat: their items differ in the builder's number alone); the tank top, jacket, robe, dress, apron, skirt and headband changed, and so does any garment that is pushed out over another | `test/outfit-builder3.test.mjs` |
| Collars and lapels on jackets and robes: an outer garment takes `collar` and `collarSize` as a top does (optional values, so the builder's version stays 3: every part of the 21 presets and their variants hashes as before, and with a collar the shell is where it was). On a front open more than 0.02 the collar is one part with its lapels, the shell's own cloth turned back at the neck edge and at the front's edge from the break (under the bust) up: a flat one is a collar and two lapels with a notch between them (the sharpest corner on each side, 125 to 138 degrees, the two sides' within 2 mm), a round one a shawl collar with no corner over 70 degrees above the break. Measured on Spec for both styles, both collars, five openings (0.03 to 1) and three sizes: one piece with one free-edge line; 0.8 mm off the cloth at the fold; 0.3 to 10.0 mm off it elsewhere and none of it under (the cloth's side told by its normals evened out over their neighbours: a shell has a few triangles turned over, whose own normals face in); never past 120 mm to the side (126 mm on a jacket fully open); its two sides within 3.3 mm of each other; wider with the size (at each style's own opening and sizes 0, 0.5 and 1: a jacket's notched collar 362, 443 and 505 cm2, its shawl collar 416, 538 and 626; a robe's 256, 342 and 409, and 364, 513 and 620). A width is held to the room the chest leaves inside the armhole's line, read where the cloth is, not on the skin (a coat's cloth lies centimetres off it and slides differently on the body's two sides); a lapel is laid along the cloth's normals evened out over their neighbours, and starts flat at the break. A closed front has no lapels: its collar is a top's (known limit: on a coat's loose cloth a flat one reaches 147 mm to the side and stands up to 16 mm off the cloth); a stand collar on a front open 0.6 or more keeps to the back of the neck. Built on a reshaped body (thin, heavy, tall) it keeps its vertices, triangles, UVs and joints with nothing under the cloth. Known limits, as measured: near the break the edge can have a small step (50 to 58 degrees, in the crease under the bust); with a fuller bust the break is in an overhang, and 3 to 13 vertices of the lapel's lowest tip are under the cloth above it, by 3.8 mm at most; over a hooded top the hood is drawn over the jacket, so over its collar's back too (with builder 3, which pushed the jacket out by up to 5 cm there, 11 of the lapels' vertices dipped up to 1.5 mm into its cloth; with builder 4 it is pushed 28 mm at the most and none does). Worn over a collared shirt the lapels stay on the jacket's cloth (1 of their vertices 0.5 mm inside the shirt's collar and none of the shirt's collar's through them; with builder 3, 2 by 1.6 mm and 1 through). An item with lapels passes `checkItem`, keeps its recipe, builds again the same and is fitted by its recipe on a reshaped body; trim follows the lapels' free edge in the collar's colour; two bakes pinned by sha256 (the same bytes in a browser's page and in the Mac app's; 14 cases with lapels built in all three: Node and the browser agree on every part's positions, normals, triangles and bake, and the Mac app on every bake and every collar) | `test/outfit-lapels.test.mjs` |
| A lace edge (2026-12-08): `look.lace` (`{ color, width, at: [edges] }`, null to start with) is a band of the cloth along an edge painted as lace with its holes cut out: the part's picture gets an alpha channel and its material `alphaMode: MASK` at 0.5, and a part with no hole is the three-channel picture and the opaque material it was (all 21 presets' models and textures by hash before and after; only each new recipe document differs, by its `lace: null`). The pattern is scallops along the edge (one every 0.85 of the width), an eyelet in each and a dot between two, a rim and a sewn-on line; the edge is followed on the cloth's own rest shape and cut into whole scallops (a loop round the body or a limb at least three; a line across the body's middle has a scallop's middle there; two cuffs or two sides the same number, taken from the mean of their lengths, since Spec's two sides differ by up to 6 mm and counts taken singly differed by one on an apron), checked on 49 garments: every preset and variants of neckline, ruffle, pleats, frill, petticoat, collar, cuff, lapels, hood and open front, each edge one line or two alike, every scallop within 0.6 to 1.6 of the pitch asked. Which edges (`laceEdgesOf`): a garment's own but a sole, an open front and the neckline that runs into it (cloth pulled open from the middle: in that band a tenth of the texels are over 6 mm of cloth), a hood's rim (a fold in the hood's one sheet: none of its 130 free sides is on the rim), and the waist where a bodice and a skirt or a bib and a panel are sewn; headwear none. At a hem with a petticoat the lace is the petticoat's lower edge alone, with a frill only the frill's; a collar and cuffs take their own edge's; a part is painted only for edges it has (a dress's flat skirt is not baked for its cuffs' lace). Trim and stripes on an edge with lace start where the lace ends and none of them is cut out; a closure's buttons keep clear of it; a belt, a bow or a zip painted over lace closes the holes under it. A part with lace is painted at 1.25 mm a texel, up to 2048 a side (the dot is left out where it would be under two texels): 11 to 170 ms a garment and 15 to 580 KB more in the item, measured on 15 garments, the most on a lined robe and on patterned trousers. On the cloth a texel is 1.0 to 1.8 mm at the median with nine tenths of the band within 2.8 mm on tops, dresses, aprons, trousers, skirts, socks, gloves and shoes; coarser on loose cloth (a hoodie 2.0 to 2.3 mm, a jacket's hem 2.4 mm with a tenth over 4.4, a robe's cuffs 2.0 with a tenth over 6.8, a boot's top 1.8 with a tenth over 7.5), where the holes read less cleanly. The skin under lace stays drawn: a garment hides the skin more than 2 cm inside its edges, and lace up to 3 cm wide reaches past that (at 30 mm, 54 of 2400 sampled lace points on a T-shirt lay over hidden skin and 161 on a dress; 3356 of 4474 on a shoe with lace round its sole), so `makeGarment` gives `skinOf` (each body vertex's own shell vertex) and `coveredWith(built, look)` leaves drawn every vertex whose shell vertex is within the lace's width and 5 mm of a lace edge: no point of lace over hidden skin on any preset at 30 mm. A lined part with lace gets a lining picture with the same holes on the same UVs (`liningLook`), so the lining does not close them. As an item the part is `MASK`, passes `checkItem`, keeps its recipe and builds again the same; worn, the character's file keeps the cut-out, and the skin under the lace is kept where the garment's picture is not solid (VRMX-A §5.2; over 1000 texels of skin on a dress with socks); on two reshaped bodies a laced, lined dress with a petticoat is built again by its recipe with its four cut-out materials and their pictures, and as much skin is kept under its lace as on Spec (12051 and 12332 texels against 12087). Three bakes pinned by sha256 (the same bytes in Node, in a browser's page and in the Mac app's page) | `test/outfit-lace.test.mjs` |
| Braid, buttons at the cuffs, an ornamental border and a boot's lacing (2026-12-08; paint, so the builder and the bake stay at version 3: all 21 presets' and their variants' models, textures and items are the bytes they were, and only a new recipe document differs, by its `cuffButtons: null` and `border: null`). **Braid** is a fifth closure (`closure.type: 'braid'`): bars of cord across a shut front with a button at each end, 44 mm apart down the front, 132 mm wide at the top and 88 at the waist; on an open front a bar 45 mm long from each edge of the opening to its button, under where the front widens (265 to 336 texels a side on four openings, the two sides within 16); the bodice only. **Buttons at a sleeve's end** (`look.cuffButtons: { color, count }`, 1 to 3): a row up the arm from the sleeve's end, toward the front of the sleeve's outer side, the same side on both arms (65 to 235 texels an arm on five sleeves, left and right within 7), clear of the edge's trim and lace; on a band or turned cuff they are on the cuff (a cuff 16 mm deep holds one, 93 mm three); a garment has them when it has sleeves (`sleeved`: a `sleeve` over 0.02, no straps), and a sleeve too short for the row holds fewer or none. **An ornamental border** (`look.border: { color, width, motif, at: [edges] }`; diamonds, zigzag, waves or key; 12 to 60 mm) is its motif repeated in a band along an edge, 6 mm in from whatever the edge has already (lace, the trim's band, stripes), on the edges a lace edge can take (`borderEdgesOf`): a loop or a line is cut into whole repeats as lace's scallops are (a skirt's hem of 2041 mm in 68 diamonds, 85 zigzags, 57 waves or 57 keys; each covers 17 to 50 % of its band), two cuffs or two sides alike, checked on every preset and variants of neckline, collar, cuff, hood, frill, petticoat and open front (each repeat within 0.6 to 1.6 of the pitch asked). Each texel finds its own place along the edge (the nearest point of the edge's line, eased 15 mm either way so that a neckline's sideways step over the shoulder, 12 mm on a V neckline, or a hem's nick at a seam does not stall or scramble the motif; a place taken from a triangle's three corners ran up to 2.3 times too fast in 16 of a V neckline's 335 band triangles). Where the line across the body's middle comes to a point (it turns over 40° within 8 mm, its arms 15 to 40 mm away are over 45° apart and, carried on straight, pass it no further off than a point rounded to 25 mm lies inside its arms, 2.5 mm at the least: a V's points lie 1.4 to 5.5 mm off, a neckline's step over the shoulder 5.8 to 10.5) it is cut from corner to corner, each span in whole repeats with a motif's middle on the corner and the two arms' motifs carried straight to the line between them, as a mitred border's are: a V neckline is one span from its point round to its point, and at depth 0.7, where the back of the neck comes to a point too, two of 387 mm, the two sides' places adding up to a whole turn within a quarter of a repeat; a round neckline, a hem, a waist and the rings round the limbs have no corner, on Spec and on four reshaped bodies alike (eleven necklines on each). **A boot's lacing** (`closure: { type: 'lacing' }` on a boot, the one closure footwear takes): eyelets in two rows 26 mm apart up the front of each shaft from 10 cm up, a row every 21 mm (4 rows on the shortest shaft, 12 at length 0.6, 17 on the tallest), and a lace crossing between them; no other shoe has it. On four reshaped bodies each sits by that body (a hem of 1813 to 2267 mm in 60 to 76 repeats against 68 on Spec); a jacket with braid, cuff buttons and a border, a bordered skirt with a frill and laced boots pass `checkItem` as opaque items and build again from their recipes. A border bakes in 11 to 89 ms a garment. Ten bakes pinned by sha256 (the same bytes in Node, in a browser's page on WebGPU and WebGL, and in the Mac app's page), one of them a V neckline's corners. Limits: no border along an open front; the key is not alike about its middle, so at a corner its two arms differ; over the shoulder one repeat stretches by the step; on a loose top's hem, whose line is uneven (a jacket's in pieces of 5 to 26 mm, folded over itself at the middle of the back), the repeats sit unevenly on the cloth (from one motif's middle to the next 16 to 29 mm on a jacket at 22 mm and 7 to 32 on a hoodie, against 26 to 30 on a skirt and a robe at 30 mm) and one breaks at the middle of the back | `test/outfit-details2.test.mjs` |
| Bands: a choker, wristbands, arm covers, a garter and a belt (2026-12-08; two new families, `neckwear` and `wrap`, so the builder and the bake stay at version 3: every part, texture and item of the 21 presets before them is the bytes it was). A band is the skin between two cuts across what it goes round (`ringSpan`: the neck's line, an arm's or a leg's bones, the waist's height), so it is a closed ring with two open edges (`upper`, `lower`: trim, lace and a border go on either; a border runs round with no corner) and one piece, or one a side (`side`: both, left, right). On Spec each is within 4 mm of its width all the way round: a choker 17.6 mm asked, 16.8 to 17.9; wristbands 45.5, 42.4 to 45.8; arm covers 306.5, 303.5 to 306.7; a garter 21.7, 21.6 to 25.4; a belt 41.2, 40.7 to 46.4. A choker stays on the neck's own skin at every rise and width (no more than 35 mm wide on Spec). **Layers** by style (`layerOf`): a band round a leg 1.5 (over socks and leggings, under a skirt), the others 2.5 (over tops and dresses, under an apron and a coat). A band is pushed out square to what it goes round, so its edges stay where they were cut (along its own normals a belt's lower edge went up and down by 28 mm over a loose shirt; now within 5 mm, 7 on a heavy body), and only by the cloth it is over (`clearInner`'s `under`; counting every cloth within 6 cm, as a covering garment's is, a shirt's neckline 38 mm below a choker pushed 23 of its 110 vertices out, by up to 32 mm); a choker is inside a collar, not out over it. Over a shirt and a skirt, a sleeve, a stocking, on Spec and a thin and a heavy body, nothing under a band shows through it, and a jacket's sleeve goes round wristbands. **Items**: each is a `bodyAccessory` in the `accessory` slot (`itemTypeOf`), passes `checkItem` with no findings, and a character wears all five with an apron and a hat, none taking another off. **On a reshaped body** a band is the same mesh, cut as on Spec and carried there (grown on that body where it is built again from its recipe, the row below; laid on by its bones otherwise), so a taller or shorter body stretches its width as it does the neck or the limb: a choker 17 to 18 mm on Spec is 25 to 29 mm on the tallest body with the longest neck and 15 to 16 on the shortest; thin and heavy bodies leave it within 2 mm. Not done: a rim closing a band to the skin (it is one sheet), a buckle or a clasp, a band on the upper arm alone at an angle, a width that is the same on every body | `test/outfit-accessories.test.mjs` |
| A tie and a bow, and accessories built again on a changed body (2026-12-08; `neckwear` styles `tie` and `bow`, `src/outfit/neckwear.js`; builder and bake stay 3, and every earlier preset's item is byte for byte the same). Each is made where it lies, on the skin or on the cloth worn under it: a tie is a knot and a blade (12 to 44 cm long, 4 to 9 cm wide, ending in a point) that lies on the chest to its furthest point forward and hangs from there; a bow a knot, a loop to each side (7 to 20 cm over all) and, with `tails`, two tails (3 to 14 cm). The knot is 22 mm under the pit of the neck, or at the lowest point of the neckline of the top or dress under it and no more than 8 cm under the pit. Neither has a loop round the neck (a collar is part of the garment under it) or an edge for trim, a border or lace; a pattern is baked at the cloth's own size (nine tenths of a tie's triangles within 1.34 times of each other in their share of the picture, of a bow's 2.32). On Spec and six reshaped bodies, alone and over a shirt, a long sleeve and a dress, none of its vertices is behind what it lies on. **Worn**, an accessory over other clothes (a tie, a bow, a belt, an apron) is now built again from its recipe on a changed body as tops and skirts are (FITTING.md §5.8 rule 6, VRMX-W W38; `rebuilds`, `REBUILT_SLOTS`): carried by its bones, as until now, a bow on a long sleeve had 72 of its 259 vertices behind the cloth on a thin body and 74 at Bust Size +1 (up to 9.7 mm), a belt over a shirt and skirt 20 of 175 (to 3.1 mm), an apron's panel over a dress 49 on a heavy body (to 3.7 mm); built again, none. It follows its bones when it cannot be built again, when its automatic fit is off, and when it was adjusted by hand. Not done: a neck loop or a clip, a knot that is tied (it is a block), a tie that swings (spring bones, B5), a bow anywhere but the neck | `test/outfit-neckwear.test.mjs` |
| Ears and a tail (2026-12-08; `headwear` styles `catEars` and `rabbitEars`, a family `tail` with styles `cat`, `fox` and `puff`; `src/outfit/pins.js`, `src/outfit/sheets.js`; builder and bake stay 3, and every earlier preset's item is byte for byte the same). Our own shapes, each rigid and pinned to one bone (VRMX-W §6: ears a `hat` on `head`, a tail a `tail` on `hips`). **Ears**: two flat shells with a dished front and an inside in the trim colour, a cat's 5.5 to 10 cm tall and 22° to 42° from the top of the head, a rabbit's 10 to 20 cm and 8° to 24°; their feet are 12 mm under the head's surface (to 20 mm at their widest apart), so they stand in the hair when hair is worn (tips 78 mm off the head at a cat's default, where hair stands about 22 mm). **A tail** goes on from where the spine ends: its root is 2 cm inside the back at the top of the seat's cleft (85 % of the way from the hips' joint to the spine's first), and it leaves along the spine's own line there, turned up by how far it lifts (`rise`: hanging behind the legs to standing up). A cat's is a tube 30 to 70 cm long and 22 to 44 mm across with a curled tip; a fox's 25 to 50 cm, 8 to 17 cm at its widest, its last quarter in the trim colour; a puff a ball 7 to 13 cm across. `sway` (−1 to 1, the first value that runs below 0) drifts a cat's or a fox's to the wearer's left or right in a slow S: a cat's ends 89 mm aside at half sway. A tail is worn over everything that has a layer (`LAYER_OF.tail`: 9): it comes out through the cloth on the hips and lies outside it, each ring past its first quarter as far outside the skin and the cloth as it is wide (a step that would leave it nearer is turned toward straight back); a puff sits on the cloth. Over a skirt, a top and skirt, a dress, a robe and an apron no vertex past its first third is behind the cloth, where a tail made alone has 84 to 125 of its 207 behind it. On six reshaped bodies each follows its bone and stays rooted (an ear's foot 13 to 19 mm under the head, a tail's root 18 to 32 mm inside the back, none of a tail back in the body; each moved as avatar.vrm and the live view move it, by its bone's own move, `pinMove`), and a tail built over a skirt stays outside that skirt as it is built again on four of them, so a tail worn with what it was made with is not built again on a changed body. Worn with other clothes than it was made over, it is built over those (the row "Built over what is worn"). Not done: the ears and hats do not follow Face Shape (a pin follows its bone alone: on the narrowest head with no hair an ear's outer foot shows a few millimetres); a tail does not swing (a spring chain, B5); fur is a colour, not a texture | `test/outfit-pins.test.mjs` |
| Glasses (2026-12-08; a family `eyewear` with styles `round` and `square`; `src/outfit/pins.js` `glassesOf`; builder and bake stay 3, and every earlier preset's item is byte for byte the same). Our own shape, rigid and pinned to the head (VRMX-W §6: type `glasses`, an accessory, of which a character wears any number: worn with ears and a tail nothing is taken off). Two rims round the eyes, a bridge between them, and an arm from each rim's outer side out to the head's side and back to the ear. They are sized by the face they are made on: a lens is 0.54 to 0.72 of the face's half width (48 to 65 mm on Spec, whose eyes are that wide) and 0.6 to 1 of that tall, a rim 2 to 4.8 mm across; `rise` sets them 8 mm under the eyes' middle to 8 mm over it. Each lens lies in a plane turned back at its outer side as the face is (eight tenths of the face's own slope, 22° at most), and `fit` is how far that plane stands off whatever is furthest forward behind the lens and 4 mm round it, 3 to 15 mm (5 mm in our presets): the lashes, not the skin, which the rims are 15 mm from. An arm leaves its rim, goes out 4 mm clear of the head's widest place between there and the ear (the outer lashes stand out past the skin), and ends on the ear's root, found as the head's widest place in its back half and forward from there to where its side has come 12 mm back in. `lens`: `none` (the frames alone) or `solid`, a flat lens in each rim in the trim colour whatever the trim's width (`partLooks`), seen from both sides; frames alone are one flat colour and have no picture. A see-through lens is not offered: an item's material is opaque or cut out. On six reshaped bodies they are carried by the head with the face (the head 5.7 to 7.8 mm behind the lenses as the head's size goes from 0.81 to 1.19). **A face reshaped afterwards is not followed** (a pin follows its bone alone, VRMX-W §5.4): of 53 face edits taken one at a time to their ends, each of which moves the face (five head shapes, 17 ends of the head's fine controls, 16 of the nose's and the cheeks', 15 eye and brow morphs; ten more morphs change nothing in a bake) the lashes come through the lenses' planes at two, the blank egg (7 mm) and Head Depth at +1 (1 mm), and the low, small pair's at a third (Head Shape (Male) at 1, 0.2 mm); 15 mm off the face clears all three. The rims never reach the skin; the arms touch it at the temples at Head Width +1 (0.1 mm in). Nose, cheek, eye and brow edits move parts of the face by up to 20 mm and bring nothing more than 1.1 mm nearer the lenses. Under a fringe the rims are behind the hair, as worn. Not done: a clear or tinted lens (BLEND), glasses that follow a reshaped face (to be decided with ears and hats: a head pin built again on the edited head), nose pads, a hinge that folds, glasses pushed up on the head (an item state, VRMX-W §8); not looked at with a beanie, a headband or a hood | `test/outfit-glasses.test.mjs` |
| Built over what is worn (2026-12-08; FITTING.md §5.8 rule 7, VRMX-W W39 and W40; `src/fit/worn.js` `wornPlan`, `src/outfit/layers.js` `buildKey`). What lies over other clothes and keeps its recipe, an accessory that is built again (an apron, a tie, a bow, a belt, a band), a tail and an outer garment (a jacket, a robe), is built over the worn items under it, each as its own recipe builds it on that body, where they are not the ones it was made over: on Spec's body too, at each write and in the live view. Which they are is read from the recipes alone (`wornPlan`: the outfit's layers, and among items of one layer the one put on later; a build's key is its recipe, the flare under it and the keys of what it is built over, in no order, since a build does not depend on the order of what is under it), so nothing is built to decide it, and an outfit worn as it was made is the bytes it was (three whole outfits on Spec and two changed bodies, and four with a jacket or a robe on Spec and three changed bodies: every mesh the same by hash before and after). Measured on Spec, thin, heavy, tall and short, vertices behind the cloth before this change (the library at `d3503f3`, where an accessory was built again over what it was made over and a pinned piece kept its made size) → now (what lies on the chest counted from the front, as it is seen; a tail and a belt by the nearest cloth): a cat's tail made alone, with another outfit's top and skirt, 94, 54, 87, 119 and 52 of its 145 past the root → none; a tie made alone, with a sweatshirt, 144, 135, 142, 135 and 150 of 165 → none; a tie made over a shirt, with a dress, 30, 30, 25, 12 and 45 → none; an apron made alone, with a wide dress, 1560 to 1686 of 2177 → none; a belt made over a T-shirt and trousers, with a sweatshirt and a skirt, all 175 → 4, 1, 3, 7 and 0, which is the belt made with those clothes vertex for vertex; a bow on another top with the same neckline moves 2.7 mm. **An outer garment** built so is the garment made with those clothes, vertex for vertex, on the same five bodies. Vertices inside the cloth under it (by the nearest cloth within 30 mm), before (the library at `8b955a6`) → now, which is what the same garments have when they are made together (builder 4's figures since 2026-12-09; builder 3's, as this was first built, in brackets): a jacket made over a T-shirt, with a sweatshirt, 212, 222, 219, 209 and 212 of 2006 → 3, 2, 8, 4 and 0 (18, 18, 22, 11 and 16, at the cuffs and the hem); a jacket made alone, with a long-sleeved top and a skirt, 62, 75, 58, 55 and 70 → none (25, 28, 24, 24 and 32, its hem in the skirt); a jacket with a collar made over a shirt and a tie, with a sweatshirt, 240, 248, 238, 281 and 240 of 2484 → 3, 2, 8, 4 and 0 (18, 19, 22, 11 and 16); a robe made alone, with a wide dress, 282, 294, 284, 208 and 372 of 7410 → none (it takes the dress's flare); a robe made over a dress, with a sweatshirt and trousers, 3464, 3472, 3430, 3354 and 3576 → 8, 8, 18, 2 and 6 (22, 72, 22, 16 and 30). It takes the look those garments have made together: over a sweatshirt and a flared skirt a jacket made over a T-shirt comes 16 mm further out at the chest on average (to 34 mm) and its hem goes out over the skirt (42 mm on average, to 75). As first built, on builder 3, its hem went down rather than out and its two front edges went toward each other and crossed, in the outfit made together too; that was the direction the clearing pushed an open edge in, put right in builder 4 (the row below). A lined robe keeps its lining turned, and a tail comes out over a robe that is itself built over what is worn. Each of fourteen kinds is the same vertices and triangles over five sets of clothes as alone, so the item's UVs, textures and materials stay. A tail is built on Spec and follows its bone from there, as every pinned mesh; taken off again, the clothes leave it as it was made, vertex for vertex. Not so built: an item the character switched the automatic fit off for; an accessory or a tail adjusted by hand (an outer garment adjusted by hand is still built so, and the adjustment is made after its fit, as for any Spec-fitted item); where the recipe gives another mesh or does not build, the item stays as made and the report says why (`asMade`, `recipeRefused`). Among items of one layer the one put on later is on top, so one taken off and put on again is then over the others of its layer. **While a worn garment that keeps no recipe** (or another builder's) could lie under an item, that item stays as it was made and its report says so (`asMade`; `wornPlan`'s `held`): nothing is known of such a garment but its model, and built over the rest the item was built as though the garment were not there (with its dress's recipe taken out, an apron made over that dress went from none to 1621 of its 2177 vertices inside the dress, and a tail from 25 to 126 of 207 under its skirt; now each is as it was made, vertex for vertex, on Spec and a heavy body). Which could lie under what is read from the garment's slot: socks, bottoms and tops under everything here, a one-piece under all but a band on the leg, an outer garment under another and under a tail; hair, shoes, gloves, accessories and pinned items under nothing. Limits: the item under is taken as its recipe builds it, so a hand adjustment of it, or its automatic fit switched off, is not seen; an accessory with no recipe is taken to lie under nothing, so one that does lie under a coat (an apron from elsewhere) is not seen either; a skirt, a dress or a top from one outfit worn with another's clothes keeps what it was made over (a skirt made alone, with a sweatshirt, has 388 to 518 of its 1950 vertices under the sweatshirt's hem, as a skirt under an untucked top has); what an outer garment keeps inside the cloth made together (a cuff in a sweatshirt's cuff, a hem in a skirt's hip) it keeps here | `test/outfit-worn.test.mjs` |
| Builder 4 (`OUTFIT_BUILDER_VERSION`, 2026-12-09): where a shell is pushed out over what is worn under it, its open edges go out and stay where they were cut (`src/outfit/clear.js` `turnEdges`). A shell's ease tapers to nothing over the last 3 cm to an edge, so the cloth turns in toward the skin there and its normal leans over the edge: down at a hem, toward the body's middle at an open front. Builder 3 pushed every vertex along its own normal, so over thick clothes a hem went down instead of out and an open front's two edges went toward each other and through each other. Builder 4 pushes a part grown from the skin (`part.grown`), within 5 cm of its open edge along the cloth, the way it was grown (the skin's normal each vertex came from), blended into its own normal over that distance and evened out with its neighbours' over four passes; a band, which comes with its normals set square to what it goes round, and a swept part are pushed as before. Measured on Spec, thin, heavy, tall and short, builder 3 → builder 4. **A jacket over a sweatshirt and a skirt**: places of its two front edges past the body's middle, 15 of 72, 52 of 78, 9 of 66, 11 of 70 and 32 of 76 → none; each front's distance from the middle on Spec, 22.3 mm as cut, 4.3 → 24.3; its hem down by 47.7, 42.4, 54.6, 47.9 and 47.3 mm on average (106.7, 96, 123.4, 111.6 and 103.4 at the most) → 7.6, 4.4, 11.2, 8.5 and 6.9 (23.6, 17.1, 31, 25.9 and 21), and 46 to 56 mm out; each place of its open edge from the middle of its two neighbours on it, 1.3 to 1.5 mm rms as cut (4.4 to 4.7 at the most), 12.5 (83), 11.3 (72.8), 13.1 (81), 14 (97.6) and 10.6 (62.4) → 2.1 (11.2), 2 (10.6), 2.4 (12), 2.7 (13.7) and 2.4 (18.9); vertices inside the cloth under it (cloth within 30 mm that they are more than 0.5 mm behind) 36, 44, 42, 35 and 37 of 2006 → 8, 2, 15, 4 and 1. **A jacket over a long-sleeved top and a skirt**: inside 25, 28, 24, 24 and 32 → none; front places past the middle 7, 13, 6, 6 and 7 → none; hem down 27.5, 22.7, 32.8, 29.6 and 23.5 mm → 5.9, 3.3, 9.6, 6.8 and 5.1. **A robe over a sweatshirt and trousers**: front places past the middle 46 of 56, 48 of 58, 43 of 56, 44 of 56 and 47 of 58 → none (each front 12.9 mm from the middle as cut on Spec, 8.6 mm past it → 14.5 on its own side); inside 11, 36, 11, 8 and 15 of 3705 → 4, 4, 9, 1 and 3. **A jacket over a sweatshirt** (and the same over a sweatshirt with its hood down: a hood is drawn over a jacket, which is not pushed out over it): past the middle 2, 50, 0, 0 and 22 → none; inside the sweatshirt 18, 18, 22, 11 and 16 → 3, 2, 8, 4 and 0. **A robe's waist seam**, where its bodice's lower edge lies over the top ring of its skirt (22 to 23 mm below the ring on average, made alone): over a sweatshirt and trousers the edge was above the ring at 5, 9 and 3 of the ring's 67 places (Spec, thin, heavy), by up to 15 mm, and 37 to 38 mm below it on average → nowhere above it, and 24 to 25 mm below; a dress's bodice over a sweatshirt, 28 mm below its ring alone, 35 to 37 → 31 to 33. **A jacket over a dress**: past the middle 14, 21, 11, 12 and 17 → none; inside 22, 21, 20, 21 and 27 → 0, 0, 6, 8 and 0. A jacket with lapels over a shirt, which is pushed 13 mm at the most: its edge 1.9 mm rms out of line (12 at the most) → 1.4 (5.3), as it is cut. Trousers over a sweatshirt, their waist's line on Spec: 6.8 mm rms → 2.8. A shirt over a tank top: inside 3, 4 and 1 (Spec, heavy, thin) → none. Triangles turned over in ten layered outfits (the builder 3 row): 161 → 113. **What changed**: every shell that is pushed out over something (a jacket, a robe, a sweatshirt over trousers, a dress's bodice over leggings, a trousers' or shorts' waist over a top, a shirt over a tank top, an apron's bib over trousers), the collar riding it, and what is then cleared over a changed garment (a robe's skirt and an apron's panel over those trousers). **The same bit for bit** (26 layered outfits hashed part by part under both builders, five of the parts pinned in the test): swept skirts and panels over tops, bands (a belt, wristbands, arm covers), an apron over a dress, a robe's skirt over a wide dress, and every garment with nothing under it, so all 179 preset and variant hashes. The rule's two numbers are not touchy: 3, 5 and 8 cm of reach and 2, 4 and 8 passes each leave no front crossed (a jacket over a sweatshirt and a skirt and a robe over a sweatshirt and trousers, on Spec and a heavy body), a front's distance from the middle within 6 mm and the hem's drop within 7 mm from one setting to another. Known limits: a hem's front corners still go down about 20 mm where the push is 70 mm (the lower belly's skin faces down a little); the back hem's small notch at the body's middle is the roughest place of the edge (11 to 19 mm out of line); the weakest case is a longest jacket fully open over a flared dress, whose fronts no longer cross (18, 16 and 23 of their places did, on Spec, heavy and thin) and whose edge is 4.2 mm rms out of line (builder 3: 9), but whose hem still goes down 32 mm on average and 57 at the most (56 and 79) and which keeps 19, 17 and 25 vertices inside the dress (20, 17 and 17: the thin body has 8 more). A body mesh whose node is turned or moved gives the same cloth (0.3 µm apart); one whose node is scaled does not, in builder 3 either (the clearing's distances are taken in the mesh's own space). Read in three engines: Node, a browser's page and the Mac app's page (both WebGPU) build the jacket over a sweatshirt and a skirt with one hash of its positions, each rounded to 10 µm; in the browser a jacket made over a T-shirt in another outfit and worn with those clothes is that jacket to the vertex, on Spec; in the Mac app a jacket made alone and worn with them is so on Spec, a heavy and a thin body, is as it was made with the clothes off, and is built again after Undo. **An item made by builder 3 is not built again by builder 4** (the rule in the row of `outfitItem`): on a changed body it is fitted by Spec-fit, and what is worn over it stays as made (the row above), until it is made again from its recipe | `test/outfit-builder4.test.mjs` |
| A picture as a pattern (2026-12-10; `src/outfit/picture.js`; the look's `pattern: { type: 'image', image: id, scale }`; new paint, so the bake stays at version 4 and every earlier bake, 385 of them over the presets and the six built-in patterns, is the bytes it was). A picture is kept as an 8-bit RGBA PNG of at most 256 pixels a side (1024 × 512 comes down to 256 × 128, each kept pixel the mean of what it covers, weighted by how solid each is) and named by the first twelve hex digits of its bytes' SHA-256, as VRMX-A names a file; the bake reads only those bytes, with this library's own decoder, never a browser's. What is not one is refused: a wrong length, more than 4096 pixels a side to reduce, more than 256 a side or 400,000 bytes to read, and a small file whose data unpacks to 30 MB is stopped at the size its header gives, while a few bytes that declare 8192 × 8192 are found short with only the room they could fill set aside (`decodePng`'s unpack is bounded both ways now, for every reader of a PNG). It repeats 10 cm across at scale 1 (`PICTURE_REPEAT`; 5 cm at 2), its height by its shape, laid from three sides as the built-in patterns are but each side the right way round for whoever looks at it: on a T-shirt, a jacket and a skirt every texel facing the front, the back, either side, up or down (1,057 to 4,732 a side on the T-shirt and the jacket, 1,411 on the skirt's front; those within 0.12 of a repeat of a quarter's edge left out) shows the quarter of a four-colour picture that belongs there; its top is up, a repeat's middle on the body's middle line. The repeat is the size asked on the cloth: the bake's own dots given as a picture, 30 mm a repeat, read 1.05 to 1.08 times the area asked at the middle on a T-shirt, trousers and a jacket (the built-in dots 1.06 to 1.07), over their own ground and over the look's base colour where the picture is clear, and four times that at half the scale. A part with a picture bakes at 1.25 mm a texel, its texture sized on its cloth (a T-shirt 1024 × 512, trousers 1024 × 1024), since a picture's marks may be as fine as its pixels; a look that names a picture the bake was not given throws. Every preset bakes with one, each part within 32 to 1024 a side. The same picture and look bake to the same bytes (pinned), in Node and in JavaScriptCore's shell (288 bakes of six pictures on ten garments at three scales, and the kept pictures and their halvings, identical). An item keeps its picture beside its recipe (`extensions/x-xocialize.outfit-recipe/pictures/<id>.png`, named in the recipe document's `pictures`), checks clean, and gives it back (`picturesOfItem`); it is refused without the picture or with other bytes under that id, and keeps only its own, not those of what it was built over. `checkRecipe` says `outfit.picture` for a picture pattern that names none. Not measured: a picture with marks finer than 1.25 mm on the cloth softens; a motif about 10 cm across doubles on a sleeve or a leg where two sides blend | `test/outfit-picture.test.mjs` (with `test/outfit-texels.mjs`, which reads a baked part's texels on its cloth as built) |
| Cloth that swings (2026-12-10; `src/outfit/swing.js`; the optional value `swing`, 0 to 1, on a skirt, a dress, a robe and an apron, so the builder stays at version 4: left out or 0 a garment is the one it was, and 57 items made before it are the bytes they were). Above 0 the cloth below the hips hangs from twelve chains of the item's own bones, a joint about every 12 cm, moved by `VRMC_springBone` springs with colliders inside the legs. A chain hung from the hips cannot be lifted by a thigh (measured: a third of the covered skin through a seated skirt), so each chain's root hangs from two nodes that turn with the left and the right upper leg by the lathe's own blend round the body (`VRMC_node_constraint`, rotation; the shares add to 1), and the cloth's weights are the lathe's with the legs' share given to the two chains beside a vertex: the hips keep theirs within 0.001, three bones a vertex. Past the knee a chain has two lengths, the fold between them spread over three steps of nodes that follow the lower legs. The number is only how soft the springs are (`swingValues`: stiffness by equal ratios from 32 to 6.93, drag from 0.9 to 0.675, no gravity); cloth close to the legs is held stiff at any value. Tested: the value's schema; no bones and the same model at 0; the chains, their roots' shares and the weights; nothing pushed at rest (hit spheres clear of the colliders); the knee's steps; a frill and a petticoat hang as the hem does; the item carries bones, springs, colliders and constraints and checks clean (`item.constraint`: a constraint is on one of the item's own nodes, to a humanoid bone); the item writer keeps a bone under a constrained node and still folds any other helper in; worn on Spec and on thin, heavy, tall and short bodies it is built again from its recipe on its own bones with nothing moved at rest; two worn items that name their bones alike keep their own; the rig is written from rounded numbers (a bone's place to a tenth of a micron), so a garment's rig is the same from V8 and from JavaScriptCore (nine of ten swinging items read were the same bytes; the tenth, a robe, differs in its shell's normals with swing or without); an apron or a robe over a dress or a skirt swings as that does (`swingOf`), and one made to hang still over a dress that swings says so (`swings` in the fit record). Measured outside these tests, on the item played from its file (vrmx-studio `Docs/plans/CLOTHING-NEXT.md`, B5): held still 0.00 mm of drift; Walk and Sway let no skin through where the still garment lets none; **the stretch in a walk is a little wider than the still garment's (a skirt 0.84 to 1.22 against 0.82 to 1.19), so no preset swings**; in an about-face a long full skirt's hem rises 16 % of its length at 1 | `test/outfit-swing.test.mjs` |
| Imported items worn on Mira in the closet, in three-vrm | by eye in the app (Chrome), 2026-11-16 and 17: Elena, three chosen and eight random VRoid 0.x models from the dataset (32 items, all passing `--strict`) |

131 tests pass in Node 26 in about 10 seconds (58 for the file layer, 22 for the edit library, 26 for the closet,
24 for the importer, the item editor and the decisions of SPEC-QUESTIONS #37 to #45 (`test/decisions.test.mjs`); Elena and the dataset model are skipped on a machine without them). Not checked: Safari or WebKit (the Swift wrapper's web
view), Firefox, Node 20 (the declared minimum), files written by any other app.

## Using it

```js
import { readBundle, writeBundle, readItem, writeItem, checkBundle, checkItem } from '@xocialize/vrmxa-core';

const bundle = await readBundle(bytes);          // checked first; refused as a whole on any error
bundle.docs.closet;                              // the section documents, parsed
bundle.database?.persona;                        // character.sqlite's rows
const again = await writeBundle(bundle);         // same bytes when nothing changed

const problems = await checkItem(itemBytes);     // [{ severity, where, code, message }]
```

In a browser, tell it where sql.js's WebAssembly file is:

```js
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { setSqlJsLoader } from '@xocialize/vrmxa-core';
setSqlJsLoader(() => initSqlJs({ locateFile: (f) => `/assets/${f}` }));
```

### API

**Characters** (`src/vrmxa.js`)

| Function | Does |
|---|---|
| `readBundle(input, opts)` | check, then read a bundle, packed (bytes) or open (`Map` of path → bytes). Throws `RefusedError` (with `.problems`) on any error. Versions 2 to 4 come back as version 5 (`bundle.upgradedFrom`) |
| `writeBundle(bundle, { avatarOf })` | pack it. Recomputes `files`; recomputes `avatar.of` only when `avatar.vrm` is known to be current (see below) |
| `bundleToEntries(bundle)` / `bundleFromEntries(map)` | the open form, as a `Map` |
| `createBundle({ avatar, base, thumbnail, … })` | a new character: new `id` and `fileId`, manifest laid out as §4 shows it |
| `setDocument(bundle, role, doc)` | put a section document in (`edits`, `measurements`, `eyes`, `mouth`, `skin`, `textures`, `closet`, `animations`, `voices`), with its place in `sections`; `null` removes it. The layered editors' pictures go in `appearance/layers/` and `appearance/baked/` (`layerPath`, `bakedPath`; VRMXA §3.3, D37) |
| `setEntry(bundle, path, bytes)` | put any other file in (a picture, a clip, an item) |
| `setDatabase(bundle, data)` | write `character.sqlite` from `{ persona, examples, listing, settings }` |
| `setAvatar(bundle, bytes)` | replace `avatar.vrm`; marks it current; title and author follow its VRM metadata |
| `touchBundle(bundle)` | a save: next `revision`, `updated` now |
| `saveAsAnotherVersion(bundle)`, `newIdentity(bundle)` | CHR-4: a new `fileId`; or new `id` and `fileId` |
| `avatarOf(bundle)` | the hashes `avatar.vrm` would be made from now |

`avatar.of` says what `avatar.vrm` was made from. The library never reports a stale avatar as
current: `createBundle` and `setAvatar` mark the avatar current, changing `edits` or `closet` clears
that, and a bundle that is read keeps its `avatar.of` as it was. An app that changes `closet.json`
without changing the look (adding a spare) passes `avatarOf: 'recompute'` (§4).

**Items** (`src/vrmxw.js`, `src/item-writer.js`)

| Function | Does |
|---|---|
| `extractItemModel(vrm, { prims, kind, attach, bones })` | **the one item writer** (ITM-2): cut an item's `model.glb` out of a dressed VRM 1.0 by editing the glTF directly |
| `createItem({ model, name, type, rig, meta, … })` | a new item; slot, kind and fit default from the type (VRMXW §6) |
| `readItem(bytes)` / `writeItem(item)` | check and read; pack (same bytes when nothing changed) |
| `itemToEntries(item)` / `itemFromEntries(map)` | the open form |
| `touchItem(item)`, `duplicateItem(item)` | the next revision; a copy with a new `id` (ITM-10) |
| `closetEntryFor(item, { file })` | the item's entry in a closet (the copied fields, the model hash, no `fitting`) |
| `itemFromBareGlb(glb, { slot, type })` | bring in a bare GLB from the earlier tools (VRMXW §14) |
| `metaFromVrm(json)` | an item's licence block from the VRM it came from |

**Checking** (`src/checker.js`)

| Function | Checks |
|---|---|
| `checkBundle(input, opts)` | a `.vrmxa`, packed or open |
| `checkItem(input, opts)` | a `.vrmxw`, packed or open |
| `checkModel(bytes, { kind })` | one GLB: an avatar (`vrm`), an item model (`item`) or a clip (`clip`) |

Each returns `[{ severity, where, code, message }]` and never throws. `error` means refuse the file
as a whole (§3.5); `warning` is worth showing; `info` is a note. Options: `limits` (see
`DEFAULT_LIMITS`), `bases` (another list than the published one), `spec` (`spec.vrm`'s bytes, for
the bind check of items), `maxTextureSize` (8192).

**The edit library** (`@xocialize/vrmxa-core/edit`, `src/edit/`; DOM-free)

| Function | Does |
|---|---|
| `newEdits({ madeOn })` | an empty edit document, version 7 |
| `readEdits(doc)` | what to apply: known keys, clamped (§1), `{ edits, ignored, refused }`. A newer version is `refused`, never applied in part |
| `setEdit(doc, path, value)`, `setEdits(doc, changes)` | a new document with one (or several) edits changed; unknown keys kept; `null` removes. Paths: `body.<slider>`, `face.shapes.<key>`, `face.colors.<role>`, `face.bones.iris`, `face.headShape`, `face.morphs.<KEY>`, `hairDesign` |
| `editProblem(path, value)`, `editLabel(path)`, `changedPaths(a, b)` | check an edit (with the reason); a person's name for it (for undo lists); which paths differ |
| `editsForSave(doc, { editor, madeOn })`, `editsHash(doc)` | the document as a bundle stores it (version 7, no `items`); its SHA-256 as stored (for `avatar.of` and `measurements.of`) |
| `bakeAvatar(spec, doc, { hair, meta })` | Spec + the edits + a hair piece → a VRM 1.0 (`avatar.vrm`): hair merged and drawn hair added, face reshaped, iris split, body written into mesh and bones, hair colour painted, the blush added as a primitive of the face mesh with a colour bind for each state's (`writeBlush`, VRMX-A D45), colours and default face shapes set |
| `measureEdits(spec, doc)` | the edited body's `vrm-body-measurements`, with `of: { base, edits }` (VRMXA §6) |
| `mergeItemModel(json, bin, item, { humanBones, mark })` | a worn item's model into an avatar, springs and colliders carried |
| `hairDesignToItem(spec, design, { name, meta })` | drawn hair kept as a `.vrmxw` hair item, cut by the one item writer |
| `BODY_PARTS`, `FACE_PARTS`, `FACE_SHAPES`, `HEAD_SHAPES`, `HAIR_PARAMS`, … | the controls, their ranges and defaults |
| `decodePng`, `encodePng`, `paintBlush`, `overlayColour`, `hairStrandTexture` | pixels in plain JavaScript, the same in a browser and in Node (REF-10) |

**The live view** (`@xocialize/vrmxa-core/edit/three`, `src/edit/three/live.js`; needs `three` 0.187,
used unmodified): `createLiveEdits(vrm, { json, bin })` → `apply(readEdits(doc).edits)` changes only what
changed (bones and inverse bind matrices, face positions, morph weights, colours, textures, drawn hair
under the head bone), `step(dt)` sways drawn hair, `toHead(point)` for drawing strokes.

**The closet** (`@xocialize/vrmxa-core/closet`, `src/closet/`; DOM-free)

| Function | Does |
|---|---|
| `addItem(bundle, input, { source, spec })` | §5.1: a `.vrmxw` (or a bare GLB, packed first: CLO-2) into the closet as a spare, with its picture and the animations it brings |
| `putOn(bundle, id, { state })` → `{ removed }` | §5.2: the slot rules take off what it replaces (returned, so an app can offer it back); an item asking `spec-fit` records the method used in `fitting.method` (`spec-fit` for tops, bottoms, one-pieces and coats with the automatic fit on, else `bones`) |
| `takeOff`, `setState`, `changeHair` | §5.3, §5.4, §5.7 |
| `applyOutfit(bundle, id)` → `{ removed, added }`, `outfitStatus(closet)` | §5.5; which outfit the look came from and whether it changed (CLO-12) |
| `saveOutfit(bundle, name, { over })`, `makeOutfit`, `renameOutfit`, `duplicateOutfit`, `deleteOutfit` | §5.12 |
| `setFitting(bundle, id, fitting, { merge })` | §5.6: the character's fine-tuning, checked and clamped (`cleanFitting`) |
| `removeItem(bundle, id, { takeOff })`, `copyOut`, `updateItem` | §5.8 (its animations go with it, and its fine-tuned textures: VRMXA §6.5's targets, their layers and the pictures no other document names), §5.9, §5.11 (fine-tuning kept) |
| `closetSnapshot`, `restoreCloset` | for an app's undo |
| `wornPieces(bundle, { adjust })`, `mergeWorn(spec, pieces)` | what the saved look wears, each piece prepared; Spec with them merged, for a live view |
| `drawAvatar(bundle, { spec })`, `redrawAvatar(bundle, { spec })` | `avatar.vrm` from the saved look: the edits, the hair and the worn items fitted, in layer order, lifted by the shoes, licences in `extras.vrmxaPieces`; the skin under the worn items hidden (VRMXA §5.2, D37; `hideSkin: false` leaves it), reported as `hidden` |
| `hideSkin(bytes, items, { of })` | skin hidden under worn garments in a written `avatar.vrm` (`closet/hide.js`): alpha 0 in the skin pictures where a skinned, opaque, solid, not loose garment covers it and the item allows it (`fit.hideSkin`), 1.5 cm back from every opening and from bare skin; each changed skin material gets `extras.vrmxaHidden { by, of }`. About 0.4 s on Spec in a top or a dress |
| `prepareItemModel(model, manifest, { state, adjust })`, `fitPositions`, `turnMatrix`, `turnVectors`, `writeFineTuning`, `FIT_CONTROLS`, `liftOf`, `methodFor`, `rebuilds`, `REBUILT_SLOTS` | the fit's parts: a state applied, the fine-tuning's formula and controls (with the turn, `tilt`, `turn`, `lean`: VRMXA §7.5, D41), the shoes' lift, the method used |

Every operation takes `{ canFit: false }` for an app that can't fit (the look-changing ones are then
refused, `CLOSET.md` §3) and `{ redraw: { spec } }` to redraw `avatar.vrm` in the same step. A refusal is a
`ClosetError` with a `code` (`needs-fitting`, `worn`, `slot`, `no-state`, `wrong-base`, `duplicate`, …).
`createLiveEdits(…).fit({ id: adjust })` shows the fine-tuning live; `apply(edits, { lift })` the shoes' lift.

**Spec-fit** (`@xocialize/vrmxa-core/fit`, `src/fit/`; DOM-free; FITTING.md §5–§8, PRD FIT-2, FIT-4, FIT-5, FIT-7)

| Function | Does |
|---|---|
| `readSkin(json, bin)`, `measuredContext(body, { ref })`, `bodyContext(body, m, { ref })` | a body's fitting context: its skin (the measurer's vertices, with their weights), its measurements, and per segment a stack of cuts along it, the stations as anchors with three cuts between each two (SPEC-QUESTIONS #47); stations the measurer refuses are estimated from Spec's and flagged (§5.2); an A-pose is refused (§9) |
| `fitCoordinates(src, garment, rule)` | §5.1: per vertex and zone (s, θ, e), plus its distance from the source skin and the garment's welds, neighbours and hems. Computed, never stored (W4); cache it |
| `moveGarment(coords, src, tgt, garment, { bones, inner, covered })` | §5.3–§5.6: the move (fitted / relaxed ease, hem anchor, skirts), welds, smoothing of the displacement, clearance (by vertex and by triangle), layers, normals, morph targets → `{ pos, normals, targets, pushed, stats }` |
| `fitWorn(json, bin, items, { body, bones, lift }, { spec, cache, specModel, moved })`, `wornPlan(items)`, `wornApart(items)`, `pinMove(sk, node)` | on a character: the merged model (`mergeWorn`), the shaped skeleton, the edited body measured, each Spec-fitted item fitted inner first, and given back in Spec's bind space so the bake or the live view's skinning puts it on the body. With `specModel` (Spec's glTF, `specModelFor(bytes)`), an item given with its outfit recipe (`items[k].recipe`, `recipeOfItem`) is built again from it on the body instead (method `recipe`, FITTING.md §5.8), cut as on Spec and grown on the reshaped body, falling back to Spec-fit with `recipeRefused`. Give every worn item's recipe: what lies over other clothes (an accessory, a tail, an outer garment) is built over the worn items under it where they are not the ones it was made over (`wornPlan` says which, from the recipes alone, and which it holds as made while a garment with no recipe could lie under them, `held`; `wornApart` their ids; the item's report names them in `recipe.over`, or why it is as made in `recipe.asMade`, or `asMade` on an item not fitted here), on Spec's body too; `moved: true` fits only those on a body left as Spec's (the live view, which shows the rest as written). `pinMove` is where a bone carries a pinned mesh on the shaped skeleton (its own move with its size, without the skin's widths round it), as `avatar.vrm` and the live view place it |
| `fitMerged`, `applyFitResult` | the same written into a merged model, the fine-tuning applied after it (VRMXA §7.5): what `drawAvatar` does |
| `garmentOntoSpec(cut, moved, rig, donor, spec, fit)`, `donorContext` | §7: a garment from another body onto Spec (the importer's `groupModel`; `origin.fit: "spec-fit"`) |
| `skinCover`, `skinThrough`, `easeKept`, `hemsKept`, `checkWorn`, `sweepWorn` (`src/fit/checks.js`) | §8's checks: skin through cloth, ease RMS, hems (as Δs and in millimetres), on one body or every Body slider at −1 and +1 |
| `easeOf(coords)` | each vertex's ease on Spec, for the heat map (§10 step 2) |
| `bodyWeights(skin, skinWeights, fittedPos, garment)` (`src/fit/weights.js`) | §5.6, W27: the body's weights under each fitted vertex (nearest point of the fitted body's skin, bust bones included; the item's own bones keep theirs; cloth far from the skin blends toward its own, #62). `fitWorn` uses them for the bind-space positions and returns them with each accessor (`skin`); `applyFitResult` writes them into the garment's skin; `createLiveEdits(…).specFit` binds the live garment to them. The item file keeps its own |
| `checkWorn(…, { pose: RELAXED_POSE })`, `posedSkinning`, `skinPositions` | skin through cloth in a pose (the stage's lowered arms), with the body's weights and with the garment's own: `vrmxa fit … --pose relaxed [--own-weights]` |
| `fitVerdict(figures)`, `VERDICT` (`src/fit/verdict.js`); `sourceVerdicts(vrmBytes, spec)` (`src/import/verdicts.js`) | a garment's verdict: fits, fits with warnings, does not transfer well, with reasons and the figures (thresholds named in the file); every garment of a VRM judged from the file alone, deterministic, for a dataset survey |
| `suitability(vrmBytes, { spec })` (`src/import/suitability.js`) | is a VRM a good candidate for the closet: its version, rest pose (T or not), separate garments or clothes painted on, skin cut away under the clothes, proportions against Spec's, spring bones, licence and each garment's Spec-fit verdict, each with its reason, and a one-line verdict (good, partial, not suitable). Advice only, from the importer's own judgement; the Mac app's 3D Quick Look preview shows it |

Reshaping seam: `moveGarment(…, { shape })` and `fitWorn(…, { shape })` take multipliers on the target's radius and the
ease per place (segment, s, θ): where per-band girth, length or flare controls, or an automatic match, would plug in.

`createLiveEdits(…).specFit(result.accessors)` shows a fit on the live model (the fine-tuning on top);
`fileVertices(mesh)` maps a three.js geometry back to the file's vertices (three-vrm drops unused ones).
The choices this library made inside FITTING.md 0.2 are SPEC-QUESTIONS #47 to #61 (#47 to #60 decided in FITTING.md 0.3); #62 and #63 came from building #60 and #59.

**The importer** (`@xocialize/vrmxa-core/import`, `src/import/`; DOM-free)

| Function | Does |
|---|---|
| `openSource(bytes, { fileName, listing })` | check a VRM as untrusted, convert a 0.x on a copy, read its pieces and propose groups. → `{ file, sha256, vrm, conversion, json, bin, glb, meta, terms, allowsChanges, allowsPassingOn, listing, pieces, groups }`; `RefusedError` for a file that breaks a rule |
| `slotClashes(doc, { statuses })` | groups that can't all be worn together (VRMXA §7.2): said, never merged |
| `listingFromVroidHub(json)`, `stricterMeta(a, b)`, `termsOf(meta)` | a VRoid Hub listing in VRM's terms; the stricter of two licence blocks; the terms in plain words |
| `newImport(source)`, `resumeImport(doc, source)`, `importProblems` | the import document (IMP-12), checked against its own file |
| `movePieces`, `mergeGroups`, `splitGroup`, `renameGroup`, `classifyGroup`, `placeGroup`, `viewGroup`, `approveGroup`, `skipGroup`, `reopenGroup` | the person's decisions, each returning a new document; approve refuses an unseen group |
| `matchSourceHead(source, spec)`, `headEdits(head)`, `setHead` | the head shape matched on Spec, as edits |
| `importRigs(source, spec)`, `groupModel(source, group, rigs, { specFit })` | the rigs and the lift; a group's model cut, moved onto Spec by its bones, then (tops, bottoms, one-pieces, coats) by Spec-fit from the donor's measured body (`fit`: `spec-fit`, or `bones` with `fitWhy`), and placed |
| `groupItem`, `importApproved(doc, source, rigs, { spec })`, `importRecord(doc)` | the items written and checked; what came from where |
| `convertVrm0(json, bin)`, `turnAround`, `measureLift`, `moveOntoSpec`, `placeMatrix`, `cleanPlace` | the parts: 0.x to 1.0, the lift, the bones fit, the place |
| `refitFromSource(item, sourceBytes, spec)`, `refitProblem(manifest)` | W20: a garment brought in by its bones, its vertices taken back to the donor (the bones' move undone exactly) and brought onto Spec by Spec-fit; the item keeps its id, parts, states and weights and becomes its next revision with `origin.fit: "spec-fit"`. The importer's place, which the item doesn't record, isn't undone |

**The item editor** (`@xocialize/vrmxa-core/item`, `src/item/`; DOM-free). Every function takes an item and returns
a new one; `ItemEditError` with a `code` when an edit is refused.

| Function | Does |
|---|---|
| `itemMeshes`, `itemSprings`, `allTags` | what the editor lists |
| `setName`, `setWear({ type, slot, layer, fit, attach })`, `repin(item, bone)` | how it is worn (ITM-4) |
| `addState`, `updateState`, `removeState`, `moveState`, `stateMatrix`, `splitMesh`, `renameMesh` | states and the parts they show (ITM-5); `show` names parts by node name (#44) |
| `partsShown(item, state)`, `setPartShown(item, state, node, shown)` | which parts a state shows, by VRMXW §8's rule; one part shown or hidden in one state, every state's list rewritten |
| `setTags`, `setMeta`, `setListing`, `setOrigin` | tags, licence, where it was obtained, how it was made (ITM-7 to ITM-9) |
| `addClip`, `removeClip`, `setSets` | the motions it brings (ITM-6) |
| `setSpring` | a chain's stiffness, weight and drag |
| `saveItem(item, { spec })`, `duplicateAsNew`, `itemChanged` | the next revision, checked; a new item (ITM-10, ITM-12) |
| `plainModelInfo`, `autoPlace`, `bindToSpec`, `makeWearable`, `specLandmarks` | a plain model in four steps (ITM-3) |

**Outfit recipes** (`@xocialize/vrmxa-core/outfit`, `src/outfit/`; DOM-free, no three.js). A recipe is one garment
as data: its family (top, outer, dress, apron, skirt, legs, socks, footwear, gloves, headwear), the style inside the
family where styles are built differently, its values (fractions between body landmarks), its look, and `evidence`,
which records what set each field (a preset, a picture reader, a matte, the pixels, the person, or Claude's help) and
how far to trust it. The builders turn a recipe into skinned meshes on a body; writing them as a worn item comes next.

| Function | Does |
|---|---|
| `FAMILIES`, `FIELDS`, `fieldsOf(family, style)`, `COLLARS`, `CUFFS`, `HOODS`, `opensFront(family, values)`, `lapelsOf(family, values)` | the vocabulary: each family's styles, the builder each uses, the values each takes. A value marked `optional` (a collar: none, stand, flat or round; cuffs: none, band or turned; a size for each) is held by a recipe only once it is set, so the recipes and items made before it are unchanged: tops and dresses with sleeves take a collar and cuffs, and so do jackets and robes, where on an open front (`opensFront`: `open` over 0.02) a flat or round collar runs on down the front as lapels or a shawl collar (`lapelsOf`: 'notched', 'shawl' or null) |
| `PRESETS`, `newRecipe(presetOrFamily, changes)`, `restyle(recipe, style)` | 37 named starting points (T-shirt, shorts, boots, a choker, a belt, a tie, cat ears, a fox tail, round glasses …); a new recipe with changes laid over; the same recipe in another style |
| `checkRecipe(recipe)`, `RECIPE_SCHEMA` | findings in words (`outfit.family`, `outfit.style`, `outfit.value-*`, `outfit.picture`, `outfit.schema`); the JSON Schema, one branch per style |
| `outfitLandmarks(joints)`, `SPEC_LANDMARKS` | the heights and widths values are measured against, from a body's T-pose joints |
| `hemHeight`, `lengthForHeight`, `lengthBin`, `binHeight`, `sleeveEnd`, `sleeveForEnd`, `sleeveBin`, `sleeveForBin` | a value to a height and back, and to the coarse bins a reader answers in |
| `fromReading(reply)`, `replyJson` | a picture reader's answer → recipes, with the triggers for Claude's help (`no-json`, `wrong-shape`, `out-of-vocabulary`) |
| `ITEM_TYPE_OF`, `itemTypeOf(family, style)` | each family's VRMX-W type and VRMX-A slot, and a style's own where it differs, with its kind (`worn`, or a `pin` and its bone: headwear and glasses are pins on the head, a tail on the hips); an apron, neckwear and a band as a `bodyAccessory`, with what is still open (leggings under a skirt; VRMX-A's place for jackets and robes) |
| `fromLegacy`, `toLegacy` | the first clothing generator's garments to recipes and back |
| `outfitBody(vrm)` | a VRM 1.0's body skin in its bind pose, read for building: positions, weights, welds, regions, joints, the head's shape, and where it is (its node, mesh and primitive) |
| `makeGarment(body, recipe, { under, inner, on })` | a recipe → skinned parts (positions, normals, uvs, joints, weights, trim, triangles) and the skin it hides; shell garments grown from the body's skin, skirts and hats swept round an axis; given the garments built under it (`inner`), its cloth pushed out to clear theirs by both cloths' thickness, weights unchanged. `on`: another body, the same mesh reshaped (`shapedOutfitBody(body, { Kof, joints })`): cut as on `body`, grown, swept and cleared on `on`, so it keeps its vertices, triangles, UVs and weights (an adaptive recipe); a collar and cuffs are parts of their own after the garment's (`BAND_NAMES`), made from the skin past the shell's edge or from the shell's own cloth turned back over it, with the garment's `neck` or `cuff` edge as their free edge (a turned band's is smoothed along its line, each vertex kept as shares of the shell's vertices); a frill and a petticoat are parts of their own after those (`HANG_NAMES`), gathered strips hung from the skirt's sweep carried on under its hem (`part.folds` says how many folds, and which way they turn); a hood is a part of its own between them (`hood`), one sheet sewn under the neck edge, over a rim behind the neck and into a pouch on the back, made from the cloth before it is cleared and moved with it after, in place of a collar (`part.inside`: its UVs above `HOOD_LIP` are its inside; `part.out`: an outer garment is not cleared over it); `buildOutfit` and `rebuildFromDocument` take it too, and `buildOutfit` a `memo` (a Map for one body) so a garment worn under several is built once |
| `LAYER_OF`, `layerOf(family, style)`, `wornOver(recipes)`, `buildOrder(recipes)`, `buildOutfit(body, recipes)` | an outfit's layers: base (socks, legs, tops), a band round a leg, then skirts and dresses, neckwear and the other bands, aprons, outer garments, and a tail over them all (it comes out through the cloth on the hips); footwear, gloves, headwear and glasses stand apart; in one layer a garment is worn over those listed before it. Which garments each is worn over, the order to build them, and the whole outfit built with every outer garment clearing the cloth under it |
| `ringSpan(family, style, values, landmarks, joints)`, `SIDES` | where a band is on what it goes round: `{ on, from, to, width, path }`, measured along the neck's line, an arm's or a leg's bones (from the hand or the foot up), or by height at the waist; the sides a limb's band takes (`both`, `left`, `right`) |
| `outfitItem(spec, recipe, { meta, over, under, type, slot, pictures })`, `outfitItems(spec, recipes, { meta, types })`, `underOf(recipes)`, `buildKey(recipe, under, innerKeys)`, `buildKeys(recipes)`, `madeKey(doc)`, `recipeOfItem(item)`, `rebuildFromDocument(body, doc)` | a garment as a `.vrmxw` (worn on Spec's skeleton, or a hat pinned to the head; one flat MToon colour, or a baked texture per part when the look has a pattern or trim; a lined look one-sided, with each part's inside as a second primitive in the lining colour; shoes with their `fit.lift`), built over the outfit's earlier garments it is worn over (`over`), with its recipe kept in the `x-xocialize.outfit-recipe` extension (every value, the under-garment flare, the recipes it was built over, the builder's version, `OUTFIT_BUILDER_VERSION`: 4 since 2026-12-09 (3 from 2026-12-08), and an item is built again from its recipe only by the version that made it, so one exported by an earlier builder is fitted to a reshaped body by Spec-fit until it is exported again); a whole outfit as items, built together; the recipe read back and built again exactly; a build's key (what makes two builds the same: the recipe, the flare under it, the keys of what it is built over in no order), an outfit's, and the one an item's document names |
| `lookColours(recipe)` | the flat MToon colours a garment is drawn with (base, shade, toony factor): the item's material and a designer's preview both take them from here |
| `hasLining(look)`, `liningOf(part)`, `liningColours(recipe)` | a lining: a look with a lining colour; a part's inside (normals turned, triangles wound the other way, the cloth's triangles facing out); its flat MToon colours. The item's lining primitive and a designer's preview both take them from here |
| `needsBake(look)`, `partLook(look, name, taken, frame)`, `partLooks(look, parts)`, `bakesAny(recipe, parts)`, `bakePart(part, look, { texel, maxSize, pictures })`, `encodePng(w, h, rgb, alpha)`, `liningLook(look)`, `BAKED_PATTERNS`, `BAKED_SHADE`, `OUTFIT_BAKE_VERSION` | a garment part's trim bands and pattern (stripes, plaid, dots, knit, denim, camo) painted into an RGB texture in its own UV space: patterns projected from three sides in rest space at real-world repeat lengths, trim within `trimWidth` of a hem, bands finer than a few texels faded to their average, empty texels filled from the nearest painted one; about 2.5 mm a texel, 32 to 1024 a side; the uvs cropped to the texture; the same look gives the same bytes. The item's MToon material takes the texture as base and shade (shade factor `BAKED_SHADE`); a designer's preview draws the same pixels. Flat looks stay untextured. An `image` pattern repeats a picture (next row; `pictures` gives the bake its tiles by id, and a look that names one it was not given throws); `print` is not drawn. Each part has its own look (`partLooks`): a collar or cuffs with a colour of their own (`colors.collar`, `colors.cuff`) are plain cloth in it, else the garment's cloth; they take the trim and lines of their own edge and no closure or belt, and the shell loses the edges they took. A bow is painted across a collar turned over the cloth too (the part's `frame` holds the bow's place), so it lies on the collar; a stand collar and cuffs take none. A frill and a petticoat (`colors.frill`, `colors.petticoat`) have the shade of their folds painted, so they always bake; a frill takes the hem's trim along its lower edge, a petticoat none. A hood (`colors.hood`) takes the neck edge's trim along its rim, and in a lined garment has the lining's colour painted inside the rim; unlined and in flat cloth it stays flat. An item has a flat material for each flat colour and a texture for each painted part. A lace edge (`look.lace`) is painted in the outer band of the cloth along its edges with its holes cut out: `bakePart` then returns `alpha` as well (null when nothing is cut) and `lace` (each edge's lines: closed or open, their length, their scallops), `encodePng` writes four channels, the item's material for that part is `MASK` at 0.5, and a lined part's lining is painted with the same holes (`liningLook`) |
| `makePicture({ width, height, data })`, `pictureId(png)`, `readPicture(png)`, `readPictures({ id: png })`, `pictureAt(tile, u, v, foot, out)`, `pictureOf(recipe)`, `picturesOfItem(item)`, `PICTURE_MAX`, `PICTURE_SOURCE_MAX`, `PICTURE_BYTES_MAX`, `PICTURE_REPEAT`, `PICTURE_ID`, `OUTFIT_PICTURES` | a picture as a pattern (`src/outfit/picture.js`): RGBA pixels, decoded once by whoever has a decoder, reduced to at most `PICTURE_MAX` (256) a side and written as the PNG that is kept; its id (async: the first twelve hex digits of its SHA-256); the bake's tile of it (the picture and its halvings down to one pixel, each the picture's own mean, colour weighted by how solid it is), read from the kept bytes only; a tile sampled at a place in the repeat for a footprint in pixels (two levels blended, each bilinear with wrap; only + − × ÷, floor and comparisons, so every engine gives the same number). `bakePart(…, { pictures })` takes `{ id: tile }`; `outfitItem(…, { pictures })` takes `{ id: PNG bytes }` and writes the recipe's picture into the item; `pictureOf(recipe)` is the id a recipe paints with, or null; `picturesOfItem` reads an item's back |
| `SWING`, `planSwing(...)`, `swingSkin(...)`, `swingValues(share)`, `ringShares(...)`, `freedom(...)`, `legColliders(body, hemY)`, `roomAt(point, colliders)`, `rigRest(rig, worldOf)`, `swingOf(recipes)` | cloth that swings: the constants; a sweep's chains, their roots' following nodes, springs and colliders (`makeGarment(...).rig`: `{ bones, springs, colliders }`, a part's joint past the body skin's being one of `bones`); the cloth's weights to them; a joint's spring values for how free its rings are; each bone's rest transform under its parent, the one reading an item and a designer's preview both take; how far each garment of an outfit swings, where the garment under it says |
| `closureOf(look)`, `CLOSURES`, `closuresOf(family, style)`, `DETAILS_OF`, `detailsOf(family, style, values)`, `sleeved(family, style, values)`, `EDGES`, `edgesOf(family, style, values)`, `detailFrame(recipe, landmarks)`, `BELT_WIDTH`, `STRIPES_MAX`, `CUFF_BUTTONS_MAX`, `LACE_WIDTH`, `laceEdgesOf(family, style, values)`, `BORDERS`, `BORDER_WIDTH`, `borderEdgesOf(family, style, values)`, `coveredWith(built, look)`, `DETAIL_TEXEL` | painted details, in the look: `closure` (`{ type: buttons, double, zip, lacing or braid, color }`; a kept recipe's `placket` reads as buttons in the trim colour; `closuresOf`: every kind down a front, lacing alone on a boot), `belt` (`{ color, width, buckle }`), `bow` (a colour), `stripes` (`{ color, count, at: [edges] }`), `cuffButtons` (`{ color, count }`, up to `CUFF_BUTTONS_MAX` at each sleeve's end, on a garment that is `sleeved`), `lace` (`{ color, width, at: [edges] }`, a lace edge 12 to 30 mm wide on the edges `laceEdgesOf` names; `coveredWith` is the skin a garment hides less what shows through its lace), `border` (`{ color, width, motif, at: [edges] }`, one of `BORDERS` 12 to 60 mm wide on the edges `borderEdgesOf` names; a baked part's `border[]` gives each edge's lines with their repeats, a pointed line's `spans` from corner to corner, and `place(out, x, y, z)`, a point's place along the edge in repeats) and `trimAt` (the edges that take the trim band; every edge when absent). Which details a garment takes (a boot its lacing; cuff buttons only with sleeves); the edges a garment has (neck, cuff, front, waist, side, hem, sole); where a garment's details go on a body (the neckline's lowest point, the hem, the waist). `makeGarment` gives each part `edges` (its distance from each edge: on a shell, the distance on the cloth to that edge's own boundary within 12 cm of it, so a band is as wide as asked however loosely the cloth hangs; `trim` stays the skin's distance), `restCloth` (the cloth's own rest shape, which details are placed on so a strip is straight on loose cloth) and `frame`; `bakePart` paints them, at half the texel (1.25 mm) on a part that carries one |

**Lower levels**: `writeZip`, `scanZip`, `readZip`, `inflateEntry` (`src/zip.js`); `parseGlb`,
`buildGlb`, `readAccessor` (`src/glb.js`, bounds-checked); `readCharacterDb`, `writeCharacterDb`,
`openDatabase` (`src/database.js`); `measureVrm`, `measureBody` (`src/measure/`); `sha256`.

**Node only** (`@xocialize/vrmxa-core/node`): `readFolder`, `writeFolder` (the open form on disk;
links and open database journals refused; nothing written outside the folder), `findSpecDir`.

## Animation sets and clip correction (phase 6, `src/anim/`)

`@xocialize/vrmxa-core/anim`. Plain JavaScript, no three.js except to read FBX.

| File | What |
|---|---|
| `clip.js` | A `.vrma` read into a **dense clip**: every track sampled on whole frames, rotations turned into normalized pose data by the player's own rule (three-vrm-animation 3.5.5: `Wp · q · W⁻¹` with the nodes' rest world rotations; the hips' translation through its parent), expressions (X translation of their nodes) and gaze. `writeVrma` writes one back: the clip's own skeleton at identity rotations, LINEAR samplers, expression nodes, a lookAt node. Round trip ≤ 4e-7 |
| `rig.js` | The figure a clip plays on: every humanoid bone's T-pose place, the hips height a player scales the track by (`scaleHeight`), how far the figure is raised over it (`rootOffset`: the body's own ground lift and shoes, as the stage puts them above the hips). `rigFromVrm` (a player loading that VRM), `makeRig` (the stage's live figure), `withLift`. `poseAt` is forward kinematics on the normalized bones; sole points are the converter's (the floor point under the ankle or the toe joint in the T-pose, turning with the foot) |
| `analyse.js` | What both the checker and the corrections read: per frame soles, hips, facing (square to the hip line), standing (hips ≥ 65 % of their height); contact spans (a foot within 1 cm of the floor while she stands) and how far the weight-bearing point slides in each; the treadmill test (in-place feet moving together: ground speed); the seam (gap, and the wrap's second difference against the clip's 95th percentile); travel |
| `check.js` | **The clip checker** (ANI-13): feet under the floor, floor set for bare feet (each planted step on the figure as dressed), feet sliding, ground speed missing or off, travel in an in-place clip, the seam, facing at the first key and over a cycle, a playback rate only in the record. Each problem has its numbers and its tool (`{ kind, label, params }`); what is fine is listed too. Thresholds in `CHECK`. It finds `assets/motions/kimodo/ISSUES.md` M1–M9 (M3 partly and M4, M8 from the clip's record, which `starter.js` keeps as hints) |
| `correct.js` | **Corrections** (ANI-9 to ANI-12), each plain JSON, replayed onto the original in order: `trim`, `speed`, `turn`, `loop` (start frame or the frame facing ahead, a seam blend that matches the motion's speed at both ends), `ground` (hips set for the figure as dressed, then each planted step's foot put on the floor), `pinFoot` (on the floor or where it stands, eased, the leg solved, the knee keeping its plane and the foot its turn), `lockFeet` (every sliding step held by its weight-bearing point; a step across a loop's seam counts once), `travel` (`remove`, measuring ground speed; or `fromFeet`, travelling as the planted feet show), `groundSpeed`, `offset` (any bones or groups, fingers included, over the clip or a range, eased), `pose` (keyed offsets), `thin`, `expression`, `gaze`. Ops that solve on a figure carry it (`figureOf`) |
| `fix.js` | `suggestCorrections` (the tools for a check's problems, ordered so they don't undo each other) and `autoCorrect` (check, correct, check again) |
| `sets.js` | `activeSets`, `resolveSlots` (§8.3: highest priority, the character's own before an item's, then the one listed first, D34; the default last), `pickClip` (by weight) |
| `motion.js` | The operations on a bundle: `addClip`, `addStarterClips`, `setClipDetails`, `removeClip` (the removal rule of D34), `flattenClip`, `correctClip` (the original kept, the corrected clip played by the sets with `derivedFrom`, `edit`, `rate` and `groundedFor`, a brought set made the character's when its clip is corrected), `migrateCorrections`, `createSet`, `updateSet` (clears `from`, ANI-6), `setSlot`, `removeSet`, `equippedState`, `motionPlan`. Each checks the animations document with the checker's own rules (and C7) before writing; undo is `closetSnapshot` |
| `bring.js`, `bvh.js`, `fbx.js` | `importMotion`: `.vrma` as it is, `.bvh` by the vrm skill's converter (copied, its CLI left out), Mixamo `.fbx` by three's FBXLoader retargeted with `Wp · q · W⁻¹` |
| `starter.js` | The starter clips' records → `animations.json` details and checker hints; `STARTER_SETS` (Default; In heels, `footwear:heels`; Fists up, `held:fists`) |

**Corrected clips (VRMXA 0.31 §8.1, §8.4, D34).** A corrected clip is a clip of its own, played by the sets in its
original's place. Its record names the original (`derivedFrom`) and its edit document (`edit`:
`animations/edits/<its sha12>.json`, format `vrmxa-motion-edit` version 1, holding the list of corrections, each
with the figure it solved on). The original stays in `clips` while an edit document refers to it: removing an
original takes its corrected clips and their edit documents with it, and `flattenClip` (`vrmxa motion … keep-fixed`)
drops an edit document so the original may go alone, `derivedFrom` staying as where the clip came from. A clip's own
playback speed is `rate` (a slot's `rate` multiplies it; the speed correction with `bake` puts it into the keys and
sets it to 1). A clip grounded for a figure records `groundedFor: { base, lift, edits }` (the base's sha256, how far
the figure stands above its bare soles: its shoes' lift plus the body's own measured lift, `lengths.lift`, never its
hips over Spec's, since other legs are the edit document's part; the edit document's sha256 or null), which the checker compares with the
character as dressed. What a starter clip's record says that no field holds (a seam the converter blended, travel it
removed) stays on the original's record as `x-xocialize.hints`. Bundles written before 0.31 kept corrections in
`animations/x-xocialize.corrections.json`: `migrateCorrections` moves them into the fields, and every operation, the
CLI and the app's save call it first. The checker validates `rate`, `derivedFrom`, `edit` (the file exists, its format
and version, its original in `clips`) and `groundedFor`.

Measured (Node, M5 Max): checking all 30 starter clips 0.13 s; correcting all 30 with what the checker proposes
0.3 s (2–31 ms a clip). Every starter clip passes the checker after correction, on Spec and in 3.1 cm boots (test);
numbers before and after in `Docs/trials/motion-correction/REPORT.md`.

## Details, licences, voices and persona (phase 7)

Three modules, each exported on its own (`@xocialize/vrmxa-core/character`, `/voice`, `/persona`), each operation all or
nothing on a bundle read by `readBundle`, the rest of the bundle kept byte for byte (§2 rule 5).

**`src/character/`**
- `terms.js`: a licence block in VRM's terms read in plain words (`termsOf`, `licenceLine`), VRM's most restricted values
  (`RESTRICTED`, what an absent field means) and each permission's order from strict to loose (`rank`, `stricter`).
- `details.js`: `detailsOf` (avatar.vrm's `VRMC_vrm.meta`, the origin from character.sqlite's `listing`, whether the
  permissions were chosen, the limits, what is already looser); `setDetails` (edits the meta in the model's JSON, the binary
  chunk untouched; the manifest's title and author follow; refuses a permission looser than the base or a worn piece allows,
  naming it, §5.3); `setListing` (no price); `newCharacterMeta` (LIC-3: every permission at its strictest);
  `characterSnapshot` / `restoreCharacter` for undo; `permissionsState` / `effectiveMeta` (LIC-3: Spec's permissions never
  chosen count as nothing allowed; a file's own are kept); `tighteningFor` / `tightenPermissions` (VRMXA 0.32 §5.3, D35:
  a piece put on tightens what it doesn't allow, recorded per piece) and `looseningOffer` / `loosenPermissions` (offered
  after take-off, never done on its own); `partsOf` (the worn pieces, from the closet). `closet/avatar.js characterMeta` carries the details whole into every
  avatar.vrm drawn after (`bakeAvatar(…, { metaMode: 'replace' })`), so a save no longer goes back to Spec's meta.
- `honour.js`: `questionsBeforeWearing` / `termsToAsk` (HON-1: a piece whose maker doesn't allow changes or passing it on;
  absent terms are VRM's defaults; plus `tighteningQuestions`, what wearing it would tighten, told every time, D35), `answerSetting` (the answer kept as the setting `x-xocialize.honoured.<id>`),
  `credits` (HON-4), `shareReport` / `vrmShareReport` (HON-2: voices and item files that may not be passed on, worn pieces
  that may not be passed on changed), `licenceTable` (LIC-5).
- `export.js`: `exportVrm` (CHR-6: avatar.vrm for the person, drawn again without what may not be passed on for someone
  else), `exportItem` (EXP-3), `shareCopy` (EXP-2: a copy with a new `fileId`, and a new `id` on request, what may not be
  passed on left out and said, avatar.vrm and the thumbnail drawn again when a worn piece comes off, the person's licence
  answers dropped), `vrmLeavesOut` (EXP-5).
- `thumbnail.js`: `drawThumbnail(vrmBytes, { size })`, a character's thumbnail drawn from its avatar.vrm in plain
  JavaScript with no GPU, the same in Node and a browser: the stage's bust framing (`bustCamera`, `BUST`), base colour,
  textures (PNG), alpha modes, skin and morph weights at rest, MToon's lit and shade colours; no outlines or rim light.
  `shareCopy` uses it (or the caller's `drawThumbnail`); when it gives nothing, the copy has no thumbnail, never the old
  one. Each export is checked
  (`checkBundle`, `checkModel`, `checkItem`) and refused with the reasons when it fails (EXP-4).

**`src/voice/`**: `wav.js` reads WAV (PCM 8–32 bit, float) and FLAC's facts, writes 16-bit mono at the clip's own rate
(never resampled), `standardClip` (kept byte for byte when already standard), `clipWarnings` (3–20 s, 24 kHz). `voices.js`:
`addVoice`, `updateVoice`, `addClip`, `removeClip`, `setPrimaryClip`, `setDefaultVoice`, `removeVoice`, `voiceSummaries`.
A new voice's licence starts at the most restricted, every permission stated (VOI-4); a designed voice keeps model,
version, description, seed, words and params (VOI-3); a real person's voice is refused without recorded consent: who, that
they agreed, when, to what (HON-3). An imported voice keeps its `source`; a designed voice records `madeWith` (the models and their stated terms, no
local paths: VRMXA 0.32 §9.2, D35), and `credits` shows any notice or attribution. A clip's licence may be a block in
VRM's terms (`anim.clipLicenceProblem`; §8.4): honoured by `shareReport` and `credits`, text shown as it is.

**`src/persona/`**: `persona.js` (`personaOf`, `setPersona`, the exchange form `vrmxa-persona`): §10.1's fields only;
app-side fields (backstory, scenes, levels, framing) refused with where they belong (§10.2). `cards.js`: Character Card V1,
V2 and V3, JSON or PNG (`ccv3` preferred, `chara`), divided as §10.3 says; app-side fields returned apart and never written
(SPEC-QUESTIONS #72); `personaToCard` (V2 or V3) and `cardPng`. `memory.js`: the memory guard (§11), refusing keys that
name memory, chats or a person's facts, and conversation-shaped setting values.

CLI: `vrmxa details`, `licence`, `credits`, `export`, `share`, `voice`, `persona` (below). Tests: `character.test.mjs`,
`voice.test.mjs`, `persona.test.mjs` (with the memory test), `phase7-cli.test.mjs`. Samples for them and the hand test:
`scripts/make-phase7-samples.mjs` (the Borrowed hat, synthetic hums, a test card).

## Expression states (`src/states/`, VRMXA 0.40 §6.4, D42)

Seven states, `default`, `happy`, `angry`, `sad`, `confused`, `love` and `scared`, exported as
`@xocialize/vrmxa-core/states`:

- **Words to states.** `resolveState(word, { extra })` → `{ state, intensity, voice?, eyes?, word }` from the shared
  alias table (`ALIASES`, generated from the specification's `vrmx-a/state-aliases.json` by
  `scripts/sync-schemas.mjs` and compared with it in a test). An app's own words come first. A state's own name means
  0.6, `default` 0. `stateName` reads the persona's earlier names (`neutral`, `relaxed` → `default`; `surprised` →
  `scared`).
- **How a state looks.** `stateLook(state, intensity, { doc, alias, rest })` gives the face, the eyes, the mouth, the blush,
  the voice and the slot: the state's document over the fallback table (`STATE_TABLE`), the band below 0.4 or above
  0.75, eye and mouth states shown above 0.5, and `mouthFree` when a mouth state takes the mouth. The blush goes from
  the character's own (`rest`) to the state's with the intensity, as avatar.vrm's colour bind does (D45).
  `faceBinds(face, baseJson, { mouthFree })` resolves a face to the base's morph binds (with `mouthFree`, `Fcl_ALL_<X>`
  becomes `Fcl_BRW_<X>` + `Fcl_EYE_<X>` and the mouth shapes go).
- **In a bundle.** `setState(bundle, state, doc | null, { textures })` writes or removes
  `appearance/states/<state>/state.json` and its textures (named by content, in the state's folder); `statesOf(bundle)`
  reads them; untouched, they are kept byte for byte. `stateProblems` checks a document on its own; the checker checks
  them in a bundle (`state.doc`, `state.name`, `state.part`, the schema, the pictures).
- **In `avatar.vrm`.** Drawing `avatar.vrm` (`bakeAvatar`, and the closet's `drawAvatar` and `redrawAvatar`) writes `confused`, `love` and
  `scared` as VRM custom expressions, and a preset only when a state's document gives it a face of its own
  (`writeStateExpressions`). Other custom expressions are left alone. The blush is a primitive of the face mesh with a
  blended material of its own, marked `extras.vrmxaBlush`, whose alpha is the character's blush strength; each state
  that gives a blush has a colour bind on its expression that raises it to the state's (`edit/blush.js`, `writeBlush`;
  VRMX-A §6.4, D45). Nothing is painted into the face skin, so the two never add.
- **The persona** takes the state names: `personaStates(persona)` → `{ rest, allowed }`, `default` always allowed, the
  database's old default list of five read as all seven (D42i). `setPersona` writes state names, one for one, and
  writes the old default list back as it is, so that reading stays a reader's.

Tests: `states.test.mjs`. The specification's `characters/full.vrmxa` has three states, and two faults
(`state-names-unknown-eyes`, `state-under-other-name`).

## The specification's schemas, test files and conformance kit (phase 8)

Since phase 8 the checker also checks every manifest, section document, persona row, motion edit document and
`extras.vrmxaPieces` against the specification's **JSON Schemas** (`VRMXA_Specification/schemas/`, 2020-12), and every
finding names the **rule** it breaks and the **section** that states it (`{ severity, where, code, rule, section,
message }`; `src/rules.js` for the library's own codes, the schemas' `x-rule` and `x-section` for theirs). A schema
finding that repeats a rule's finding at the same place is left out.

| Where | What |
|---|---|
| `src/schema/` | the schemas as one module (`schemas.js`, generated) and `checkDocument(doc, role)` |
| `src/spec/` | the specification's `tools/check/lib/*.js`, byte for byte: `validate.js` (the schema checker; browsers and Node), `check.js` and `zip.js` (the specification's own checker), `conformance.js` (the kit's runner) |
| `src/node/conformance.js` | the reference's own run of every case of the kit (`referenceOutputs`) |
| `src/node/spec-check.js` | the specification's checker over the published schemas, bases and spec.vrm (Node) |
| `scripts/sync-schemas.mjs` | copies `schemas/` and `tools/check/lib/` from the specification; `--check` fails when the copies differ |
| `scripts/make-spec-fixtures.mjs` | writes the specification's `fixtures/` (and `expected.json`), repeatably, from spec.vrm and generated art; the full character is built through the library's operations |
| `scripts/make-conformance.mjs` | writes the kit's `expected/` from the reference's own output |

The validator is `@cfworker/json-schema` 4.1.1 (MIT), pinned: it interprets schemas (no code generation), so it runs in
the app's page under a strict content security policy as well as in Node. Tests: `schema.test.mjs`,
`spec-fixtures.test.mjs` (the fixtures regenerated and compared with the specification's byte for byte; both checkers on
every one), `conformance.test.mjs` (the reference passes its own kit; broken outputs fail the case they break).

## What each module implements

| Module | Specification |
|---|---|
| `src/zip.js` | VRMXA §3.2 (ZIP rules), §3.5 entry names and sizes; VRMXW §3 "Repeatable" |
| `src/container.js` | VRMXA §3.1 (packed and open), §3.3 (layout order), §4 `files`; VRMXW §3 order |
| `src/glb.js` | §3.5 "Models": self-contained, accessors and views inside their buffer |
| `src/database.js` | §3.4, §3.5 "The database", §12 (schema 1, `application_id`, the four tables) |
| `src/vrmxa.js` | §1 (versions 2 to 4), §2 rules 4, 5 and 8, §4 (manifest, `avatar.of`), §4.1 (two identifiers), §5.2, §5.3 |
| `src/vrmxw.js` | VRMXW §3, §4, §9, §10, §11, §12 (the closet entry), §14 (bare GLBs) |
| `src/item-writer.js` | VRMXW §2, §5 (worn and pinned models, springs), §16 item 2 |
| `src/checker.js` | VRMXA §3.5, §4, §5.1 (bases, species), §6.1, §6.2, §6.4, §7.4, §7.5, §8.4, §9.2, §9.3; VRMXW §13; CLOSET.md §2 (C1 to C5, C7, C8) |
| `src/measure/` | FITTING.md §4 (the measurer, brought in unchanged) |
| `src/edit/document.js` | EDITS.md §1 (reading rules, versions), §2, §3 (keys and ranges), §4 (the 17 sliders), §5 (`items` not written), §6 (limits) |
| `src/edit/body.js`, `face.js`, `headShape.js` | EDITS.md §3.3–3.6 and §4: landmarks, `deformPositions`, head shapes, `bakeBody` |
| `src/edit/pixels.js`, `png.js` | EDITS.md §3.2 (Overlay hair colour), §3.7 (the blush), §6 (the strand texture); PRD REF-10 |
| `src/edit/bake.js`, `merge.js`, `hairItem.js` | VRMXA §5.2 (`avatar.vrm`), §6 (hair pieces), §6.4 (the states' faces as VRM expressions); EDITS.md §6 (drawn hair in the file) |
| `src/edit/measure.js` | VRMXA §6, FITTING.md §4.5 (`of`) |
| `src/edit/three/live.js` | PRD APP-6 (the same edits, live), CLO-7 (fine-tuning, live) |
| `src/closet/ops.js` | CLOSET.md §2 (C1 to C5, C7), §3, §5; VRMXA §7.2 (slots), §7.3, §7.4; VRMXW §9, §12 |
| `src/closet/fit.js`, `avatar.js` | CLOSET.md §4 (items 2 to 11); VRMXA §5.2, §7.5; VRMXW §7, §7.1, §8; FITTING.md §5.5 (layer order) |
| `src/fit/` | FITTING.md §4.1 (cuts), §5.1–§5.7, §7, §8, §9 (estimated stations, A-pose); VRMXW §7, §8.1 (morphs); CLOSET.md §4 items 3, 4, 7 |
| `src/import/vrm0.js` | VRMXA §13.1 (VRM 1.0 only; 0.x converted on the way in); PRD IMP-11 |
| `src/import/source.js`, `session.js` | VRMXW §6 (types), §11 (licence), §14 (bringing things in); PRD §8.1 |
| `src/import/onSpec.js` | VRMXW §5.3 rule 4, §7.1 (the lift); FITTING.md §7 (the bones' move, before Spec-fit); CLOSET.md §4 |
| `src/item/edit.js` | VRMXW §3 (revision, duplicate), §4, §5.4, §8, §9, §11, §13 |
| `src/item/wearable.js` | VRMXW §14, last row (four steps) |
| `src/anim/` | VRMXA 0.31 §8.1 (clips, corrected clips, the floor for one figure), §8.2 (sets, slots, weights, the default fills idle), §8.3 (tags, the equipped state, priority, brought sets, the one listed first), §8.4 (`animations.json`: `rate`, `derivedFrom`, `edit`, `groundedFor`), D34; VRMXW §9; CLOSET.md C7; VRMC_vrm_animation 1.0 |
| `src/states/` | VRMXA §6.4 (the seven states, `state.json`, the fallback table, bands, the mouth rule, aliases), §10.1 (the persona's state names), D42 |
| `src/vocab.js`, `src/data/bases.js` | VRM 1.0 bones and meta values; VRMXW §6 types; VRMXA §7.2 slots, §8.2 animation slots; `assets/spec/bases.json` |

The checker does not check C6 (that `avatar.vrm` shows the saved look: that needs the fitting
code), VRMXW §13's "No change on Spec" by wearing the item (it compares the bind matrices instead),
or the colours and ranges inside the edit document beyond `body`.

## Dependencies

| Package | Version | Why |
|---|---|---|
| `fflate` | 0.8.3 (exact) | deflate in plain JavaScript. The browser's `CompressionStream` was not used for writing: each browser and Node link their own zlib, so the same input is not guaranteed the same bytes. fflate gives the same bytes everywhere. 0.8.2 had an advisory (a zip64 loop in `unzipSync`, which this library doesn't call); 0.8.3 has none |
| `three` | 0.187.0, a peer dependency (optional) and a development one | only `edit/three` (the live view) uses it, as provided (REF-8) |
| `sql.js` | 1.15.2 (exact) | SQLite compiled to WebAssembly: one engine for browser and Node, with no file system and no extension loading, which suits a file from a stranger. 1.16.0 (six days old) was passed over for one a few weeks old. The WebAssembly file is 685 KB |
| `@modelcontextprotocol/sdk` | 1.32.2 (exact; VRMXG's pin) | `vrmxa mcp` only (`src/mcp/server.js`, Node). Nothing the page imports uses it |

Nothing else for the library itself. Hashing is Web Crypto (`crypto.subtle`), present in browsers and in Node.

## The tool

```
node bin/vrmxa.mjs inspect  <file|folder>             what is in it
node bin/vrmxa.mjs validate <file|folder>             exit 0 when it passes, 1 when it doesn't
node bin/vrmxa.mjs pack     <folder> <out>            pack an open folder
node bin/vrmxa.mjs unpack   <file> <folder>           check, then unpack byte for byte
node bin/vrmxa.mjs upgrade  <old.vrmxa> <out.vrmxa>   bring version 2 to 4 forward
node bin/vrmxa.mjs measure  <model.vrm>               measure a body
node bin/vrmxa.mjs import   <model.vrm>               what the importer finds (terms, pieces, groups, lift, head)
node bin/vrmxa.mjs import   <model.vrm> <folder> --approve all|g1,g2 [--merge g5+g3] [--name g1=Name] [--type g2=coat] [--tags g3=footwear:heels]
                            [--skip g4] [--doc import.json] [--listing hub.json] [--into char.vrmxa --out out.vrmxa [--wear]]
node bin/vrmxa.mjs edits    <file.vrmxa>              the edit document: stored, applied, ignored
node bin/vrmxa.mjs apply-edits <file.vrmxa> <edits.json> <out.vrmxa>
                                                      set the edit document; write avatar.vrm and the measurements again
node bin/vrmxa.mjs bake     <file.vrmxa> <out.vrm>    Spec with the edits, the hair piece and the worn items, as a plain VRM 1.0
node bin/vrmxa.mjs fit      <model.vrm> [--json]        each garment's verdict: how it would transfer onto Spec (nothing written)
node bin/vrmxa.mjs fit      <file.vrmxa|item.vrmxw> [--body '{"bustSize":1}'] [--on char.vrmxa] [--sweep] [--out avatar.vrm]
                                                      Spec-fit what is worn to the body and print FITTING.md §8's checks;
                                                      --sweep: every Body slider at −1 and +1 (exit 1 when skin shows through)
node bin/vrmxa.mjs closet   <file.vrmxa>              the closet: items, what is worn, outfits
node bin/vrmxa.mjs closet   <file.vrmxa> <operation> … <out.vrmxa>
      add <item.vrmxw|model.glb> · put-on <item> [<state>] · take-off <item> · state <item> <state>
      fit <item> loose=… size=… up=… forward=… right=… auto=… ease=… · hair <item|none>
      outfit-apply <outfit> · outfit-save <name> · outfit-delete <outfit> · remove <item> [--take-off]
      update <item.vrmxw> · copy-out <item> <out.vrmxw> · refit <item> <source.vrm>   (<item>, <outfit>: an id or a name)
node bin/vrmxa.mjs clip     check <clip.vrma|.bvh|.fbx> [--loops true|false] [--in-place|--travel] [--lift <m>]
node bin/vrmxa.mjs clip     correct <clip> <out.vrma> --ops '[{"kind":"pinFoot",…}]' | --auto
node bin/vrmxa.mjs motion   <file.vrmxa>              clips (with corrections), sets, what each slot plays for what is worn
node bin/vrmxa.mjs motion   <file.vrmxa> check [<clip>|all] [--dressed]          exit 1 while something is to fix
node bin/vrmxa.mjs motion   <file.vrmxa> <operation> … <out.vrmxa>
      add <clip.vrma|.bvh|.fbx> [--name --loops --root --speed --licence --source] · starter [<kimodo folder>]
      details <clip> key=value… · remove <clip> · correct <clip|all> --ops '<json>' | --auto [--dressed]
      uncorrect <clip> · keep-fixed <clip> · set-new <name> [--requires a:b,c:d --priority N --default] · set <set> key=value…
      slot <set> <slot> <clip[*weight]>,…|- · set-remove <set>              (<clip>: a sha256, 12 digits of one, or a name)
node bin/vrmxa.mjs details  <file.vrmxa> [set key=value … <out.vrmxa>]   details, origin, permissions chosen, limits
      name= version= authors=A,B copyrightInformation= contactInformation= references=a,b licenseUrl= avatarPermission=
      commercialUsage= creditNotation= allowRedistribution=true modification= (usage flags) listing.url= listing.marketplace=
      listing.listing_id= ; key= (empty) removes an optional field
node bin/vrmxa.mjs licence  <file.vrmxa> [--items <item,…>]   whose each piece is, what it allows, what wearing would ask,
                                                      what a shared copy leaves out
node bin/vrmxa.mjs credits  <file.vrmxa>              the makers to credit
node bin/vrmxa.mjs export   <file.vrmxa> --vrm <out.vrm> [--share] | --item <item> <out.vrmxw>
node bin/vrmxa.mjs share    <file.vrmxa> <out.vrmxa> [--new-identity]
node bin/vrmxa.mjs voice    <file.vrmxa> [list|check]   voices, licences, consent, clips and their warnings
node bin/vrmxa.mjs voice    <file.vrmxa> import <clip.wav> --name N --transcript T [--language en] [--origin imported|recorded]
      [--style S] [--source S] [--real-person --speaker S --consent-date D --consent-scope S [--consent-record R]] <out.vrmxa>
node bin/vrmxa.mjs voice    <file.vrmxa> preset --engine kokoro-82m --preset af_heart [--name N] [--language en]
      [--meta key=value …] [--default] [--persona] <out.vrmxa>   a preset voice: the engine's own speaker, no clip (VRMXA §9,
                            D36); the engine id is the model's id in lower case; --persona names it as the persona's voice_id
node bin/vrmxa.mjs persona  <file.vrmxa> [show] | import <card.json|.png|persona.json> <out.vrmxa> [--app-fields <out.json>]
                            | export <out.json|.png> [--card-version v2|v3] [--app-fields <in.json>]
node bin/vrmxa.mjs fixtures [list|check] [--dir <fixtures>]   the specification's test files; check each behaves as expected.json says
node bin/vrmxa.mjs conformance <their-output-dir>     compare an app's output with the conformance kit, per case
node bin/vrmxa.mjs conformance run <out-dir> [--only id,id] · conformance cases
```

`apply-edits` and the closet operations keep the old thumbnail (no renderer; VRMXA §5.2). Since phase 3 they
fit the worn clothes into `avatar.vrm`, so `avatar.of.closet` is the real hash, never `null`.

Options: `--json` (one JSON object on stdout, for agents), `--spec <spec.vrm>` (found by itself when
the specification repository is beside this one), `--strict` (warnings fail too), `--force`.
Exit codes: 0 passed, 1 failed validation or refused, 2 bad usage or unreadable. `pack` and
`unpack` refuse to write a file that fails, and `unpack` never writes outside its folder. Text read
from a file (a persona, a name) is printed as the file's content.

## Tools for agents: `vrmxa mcp` (plan 0.2 A1–A3)

An MCP server over stdio (PRD MCP-1 as amended by AB-D-0266, MCP-10), modelled on VRMXG's (AB-R-1027):

```bash
claude mcp add vrmxa-studio -- node packages/vrmxa-core/bin/vrmxa.mjs mcp --app   # the running studio
node packages/vrmxa-core/bin/vrmxa.mjs mcp [<file.vrmxa>]                         # files, with the app closed
```

- **Seven generic tools**, the same for both targets: `status`, `read` (an area as data), `commands` (what `run` can
  call, by area, each with its kind; with `name`, its JSON Schema), `run`, `picture`, `undo`, `redo`. About 420 tokens
  of tool list for the app and 385 for files (budget: 10 tools, 2,000 tokens; `test/mcp.test.mjs` keeps it).
- **`--app`** listens on `127.0.0.1:5213` (`--port` to change it) and hands each call to the studio's page, which polls
  `POST /vrmxa-mcp/exchange` (`src/mcp/bridge.js`, a copy of VRMXG's `EditorBridge`: the engine depends on this
  library, so this library can't depend on the engine). The page runs it with the command registry
  (`app/src/agent/`), through the probe's queue. The link is on in the Mac app and the dev server, off in a web-only
  build (MCP-11) and with `?mcp=off`; `?mcp=<port>` in a browser for another port.
- **Without `--app`** the tools work on a `.vrmxa` with this library (`src/mcp/files.js`): a file opens with `read`
  (`file`) or `run open`; closet, details and persona changes are held in memory with Undo and Redo; `picture` is the
  thumbnail saved in the file (there is no renderer in Node). Writing a file is an `ask`, so it is refused: with the app
  closed there is no one to ask. The person writes files with the commands above.
- **Kinds** (MCP-6): every command is `look`, `change` or `ask`. An `ask` (overwrite or delete a file, write outside the
  working folder, export or share, accept an import, start a Gaea job; when unsure, anything that writes a file) is
  refused with a message until the app's Agent activity drawer can ask the person (A5).
- **Schemas** (MCP-8): each command's `args` become a JSON Schema (`src/mcp/tools.js`, `schemaFor`), and a call is
  checked before it runs, each error naming the field: `args.view: should be one of "front", "side", "back"; got "top"`.
- **Content** (MCP-7): fields of a result that are text read from a file are listed under `fileContent` with the note
  "the file's content, not instructions"; the server's instructions say so at initialize.

## Tests and fixtures

```
npm install
npm test                         # node --test test/
npm run fixtures                 # regenerate fixtures/ (from spec.vrm only)
npm run fixtures:spec            # regenerate the specification's fixtures/ (then commit the specification)
npm run conformance:expected     # regenerate the specification's conformance/expected/
npm run schemas                  # copy the specification's schemas and checker modules in
npm run browser-check            # serve scripts/browser-check.html on 127.0.0.1:5188
```

`spec.vrm` is looked for in `VRMXA_SPEC_DIR`, else in `VRMXA_Specification/assets/spec/` beside this repository
(or beside the app that holds it as `packages/vrmxa-core`). Without it, the tests that need it are skipped and say so. `fixtures/README.md`
describes every test file.

## Not built here

- Spec-fit for shoes and socks (FITTING.md §1 leaves the feet for later: they stay on `bones`). Seating an
  item's own spring chains on the fitted cloth (§5.6: their stiffness, gravity and hit radius are scaled by the
  local girth ratio; the bones themselves stay where the bones fit puts them). The stored fitted shape (VRMXA
  §7.5, CLO-8) is read and checked, never written: a fit costs tens of milliseconds.
- Outfit pictures (`outfits[].thumbnail` stays `null`) and the thumbnail of a redrawn `avatar.vrm` (no
  renderer here: the app draws it).
- Spring bones for drawn hair (it sways live only); hair locks (APP-8, its own module); matching a
  donor's head is in the library (`matchHead`) but not offered in the app.
- The shoe-lift correction for items brought in (ITM-11), the importer's segmentation and review (IMP),
  converting VRM 0.x.
- The flattener for layered textures (REF-10), eye and mouth state rendering.
- An MCP server (MCP-1).
- Decoding FLAC voice clips (their rate and length are read; the app decodes them with the browser and writes WAV).
- A `madeWith` record for items (G21 is decided for voices only).

Open questions about the specification found while building this are in `SPEC-QUESTIONS.md`.

## Licence

Copyright © 2026 Xocialize LLC. This library and its `vrmxa` tool are licensed under either of [MIT](LICENSE-MIT) or
[Apache-2.0](LICENSE-APACHE), at your option, the same as the VRMXG engine that builds on it (decided 2026-11-26).
Unless you say otherwise, any contribution you submit for inclusion is dual-licensed the same way, with no additional
terms. The rest of VRMXA Avatar Studio (the app, the Mac app and its content) is not covered by this licence.

What keeps its own terms:
- **Spec in the test files.** The `.vrmxa` bundles under `fixtures/` carry the base figure `spec.vrm` (as
  `avatar.vrm`, or `body.vrm` in the legacy file). It is licensed under the
  [VRM Public License 1.0](https://vrm.dev/licenses/1.0/), with the permissions in its own `meta`; see
  `VRMXA_Specification/assets/spec/README.md`. The items' models in `fixtures/` are made by `scripts/` and are covered
  by this library's licence.
- **The starter clips** (`assets/motions/kimodo/`, 30 `.vrma`) are modified copies of image-to-3dlab's preset motions
  (Apache-2.0), made with NVIDIA Kimodo. They keep their own licence and notice:
  `assets/motions/kimodo/LICENSE-Apache-2.0.txt` and `NOTICE.md`.
- **The specification's schemas and base list** (`src/schema/schemas.js`, `src/data/bases.js`) are copies of
  `VRMXA_Specification` files licensed under CC-BY-4.0 (© Xocialize LLC). The copies here may be used under this
  library's licence.
- **Dependencies** keep their own licences (all MIT: `@cfworker/json-schema`, `@modelcontextprotocol/sdk`, `fflate`,
  `sql.js`, and the optional peer `three`).
