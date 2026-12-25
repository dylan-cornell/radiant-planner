# Radiant Planner

An open-source project for planning radiant floor heating on a phone, tablet or desktop.

[Open Radiant Planner](https://dylan-cornell.github.io/radiant-planner/)

**v1.4.6 · Allow a manual diagonal beyond the transition**

In **Routes → Edit**, choose **Override supply** or **Override return** on the **Diagonal beyond transition** warning. You can also select either or both feeds under **Allow diagonals beyond transition**. This permits diagonal segments on the selected feeds of this loop. It keeps the drawn path, transition length and other routing checks unchanged.

Use **Lock edits** or **Keep & lock group**, then **Show on plan**. The project saves the override and the reports flag it for review. To restore the grid direction check, clear the corresponding checkbox and adjust the path if needed. **Undo edit** and **Redo edit** work with both controls.

**v1.4.5 · Save a loop while other feeds need work**

In **Routes → Edit**, use **Lock edits** to keep the selected loop and your changes while unrelated, unlocked feeds still need attention. The planner checks the selected loop, all changed loops, both sides of a port swap and existing locks against neighboring feeds. Unresolved conflicts stay visible in Routes and on the plan. **Keep & lock group** still requires the whole group to pass.

Choose **Edit P2 return** or **Edit P2 supply** in a warning to switch directly to that feed and its nearest editable point. Use the loop selector at the top to return to P1. Your unsaved changes stay in the editor. The **Loop port** control reassigns ports, so use it only when you intend to move or swap connections.

**v1.4.4 · Find and fix crowded feeds**

In **Routes → Edit**, a spacing warning names the two feeds and shows their closest center-to-center gap and the minimum required there. Choose **Zoom to gap** to see the marked points. **Next** cycles through the conflicts, including diagonal segments that extend past the transition.

Tap a feed name to edit that supply or return. **Fit feeds** tries to move the selected port’s approach onto its grid lane while keeping the floor runs, port assignments and spacing settings. Review the result, then choose **Keep & lock group → Show on plan** or **Undo edit**. If the planner cannot find a fit that passes the checks, the draft stays unchanged. Adjust the marked leads by hand or undo the edit. The inside-circle override only applies within the circle.

**v1.4.3 · Manual connections at the manifold**

Open **Routes → Edit** beside a loop. Select **Supply** or **Return** and tap the radius beside **Override inside circle** to zoom to the dashed connection circle. If the two-dimensional drawing shows takeoffs crossing or overlapping at different elevations, enable the override on the affected loop. Both leads may cross other feeds on that same manifold inside the circle. Verify their actual separation and bend clearances on site.

The override is off by default. It permits departures from the feed grid inside the circle. The boundary and exterior stay checked, as do floor crossings, other manifolds, keep-outs, wall clearances, port connections, self-crossings, configured bend limits and loop lengths. The approved radius can shrink with the current connection circle but cannot automatically expand past the size you approved. Set a positive **Connection radius** in **Piping → Feed spacing & corridor** to enable the control.

Choose **Keep & lock group** and **Show on plan** to save. The route, installation and material reports flag the override for review. To remove it, clear the checkbox and correct any remaining conflicts before saving again. **Undo edit** and **Redo edit** also work with the checkbox.

**v1.4.2 · Automatic manifold transitions**

Choose **Routes** and select a pattern. New manifolds start with integrated feeds, automatic transitions, floor-matched spacing and congestion highlighting. For each active manifold the planner checks 1″ (25.4 mm) steps from shortest to longest. It first tries up to 4 ft (1.2192 m), then extends only as needed to 8 ft (2.4384 m). The preview shows the result for each manifold. **Show on plan** applies it. When routes are visible, editing the layout recalculates the lengths in the background.

The search keeps your spacing, explicit connection radius, pinned ports and locked runs. If no length passes, the planner flags that manifold and uses the 4 ft starting value for review. Try moving the manifold or splitting the group. Confirm port clearances, bend radii and tubing allowances before installation.

Under **Piping → Feed spacing & corridor → Transition mode**, select **Manual** to set a fixed maximum. Previously saved explicit lengths stay manual. Integrated manifolds without a saved length use Automatic. Older projects with integration off can opt in per manifold.

**Manual mode · Find the shortest manifold transition**

In Manual mode, choose **Find shortest transition** for a one-time suggestion. The search keeps the floor and feed spacing you chose. It checks all groups on that manifold together, including locked runs and pinned ports. Choose your pattern in **Routes** first or the search will use Spiral.

The planner tests lengths in ascending 1″ (25.4 mm) steps through 8 ft or your current maximum, whichever is greater. It also checks your exact saved maximum if it falls between steps. A longer suggestion is flagged. Review the diagram, loop count, longest loop and any warnings before applying. **Apply** changes only this manifold’s maximum. An automatic connection radius follows the maximum, while an explicit radius stays fixed. **Cancel search** and **Dismiss** leave the plan alone. **Undo** restores the previous setting.

The result is the shortest passing length found at that resolution for the selected routing settings. Verify manufacturer bend limits, takeoff clearances, coverage and extra tubing per end before installation.

**v1.4.0 · Spread long manifold feeds onto the floor grid**

Select a manifold in **Piping → Feed spacing & corridor** and turn on **Integrate feeds into floor pattern**. New manifolds start with integration on. Older projects retain the original routing until you enable it for each manifold. Existing locks stay stored. If their geometry conflicts with the new rules, restore the original settings or unlock the group to regenerate it.

- **Maximum transition** is measured along each supply and return from its manifold end. With the manifold selected, white dots mark this distance on long leads. A short lead can terminate before the dot.
- **Min. centers** defaults to 2.5″ in integrated mode. The spacing check starts outside the adjustable dashed connection circle, initially half the transition distance up to 24″. Lines converge schematically inside this circle. Verify the actual port takeoffs, minimum spacing and bend limits with the tubing and manifold manufacturers.
- Beyond the transition, straight runs follow the floor axes. The router reserves parallel lanes at the group's pipe spacing or the selected **Custom spacing**, then shortens nearby passes. The pipe grid follows the routing corridor and is independent of the drawing's snap grid. Both leads count toward coverage and loop length. Set **Min. bend radius** in the PEX settings to size automatic feed bends on rectangular layouts.
- Amber highlights identify feeds that fail spacing or transition checks. **Highlight congested piping** controls the overlay only. A flagged preview is blocked from locking and installation sign-off. Try a longer transition, adjust the manifold location or split the group. Use custom spacing only where the design allows it. Check **Optimize routes → Show gaps** before installation. Small or irregular groups may need manual editing.

## Routing around adjoining keep-outs

Open **Routes** to recalculate an unlocked group. When aligned keep-outs form one obstruction along a wall, the router turns in front of it. It also checks a spiral layout with loop boundaries at the ends of the obstruction so adjacent loops can reach the wall.

A seam narrower than one pipe spacing can be skipped when the edges align within half a spacing beside a wall. Review **Optimize routes → Show gaps** for the resulting coverage. Keep-outs stay individually editable, and the original clearances still apply.

## Manifolds drawn to scale

The manifold body and port centers zoom with the floor in the plan and manual editor. The same footprint appears in previews, printed plans and DXF equipment outlines. Labels and touch targets stay usable when zoomed out.

In **Piping**, select a manifold and set **Body length** and **Plan depth** in inches or millimeters. Length runs along the ports and must exceed the distance from the first to the last port. Depth is the front-to-back projection in plan view. **Reset size** restores both defaults. These dimensions change the drawing only. They leave the center, port spacing and routes in place. Allow separately for fittings, valves and service clearance.

- Default lengths for 2–12 ports use dimension L from the [Watts D38SS installation sheet, page 2](https://www.watts.ca/dfsmedia/0533dbba17714b1ab581ab07a4cbb521/629297-source/639228403520000000/81021304-is-ss-manifold.pdf#page=2). A six-port body is 15.16″ long. Other counts and unusually wide port spacing use an estimate that fits the ports. Default depth is an estimate of 3⅜″ based on the lower header projection.
- Check **Port spacing** against your actual hardware. The installation drawing shows 2 3/16″ while the [Watts submittal](https://www.watts.ca/dfsmedia/0533dbba17714b1ab581ab07a4cbb521/46112-source/639219426150000000/wr-radiantpexplus-submittal-manifold-en.pdf) lists 2⅛″. The planner keeps saved spacing and uses 2″ when unset.

## Clean up rounded floor connections

If a supply or return point goes past the floor connection and doubles back along the same pass, rounding the adjacent corner removes the overlap. The editor keeps the requested radius and moves the floor endpoint to the tangent only when needed. The next floor turn stays in place. **Undo edit** restores the original points.

## Rounding a feed corner

1. In **Piping**, set **Min. bend radius** from the tubing manufacturer's specifications. This setting applies to floor turns and rounded feed corners. Zero disables the minimum check.
2. Open **Routes → Edit** for a loop and choose **Supply** or **Return**. Tap an interior point or use the arrows to select it. On a straight lead, pull the line sideways to create a turn.
3. Enter the centerline **Bend radius** in inches or millimeters and choose **Round corner**. The field initially uses the configured minimum or, if unset, 6 in (152.4 mm). This fallback is an editing default. Check the minimum for your tubing before use.
4. **Round all corners** applies the displayed radius to unrounded turns on both leads of this loop. It keeps existing radii and reports skipped corners. Two bends sharing a straight section must have room for both curves. Move a point or change the radius if a curve does not fit.
5. Tap a curve or its handle to **Update radius** or **Remove rounding**. The dashed guides meet at the original corner. Drag that handle to move the bend. Use **Undo edit** to reverse an individual edit or a whole batch.
6. Review the total length and any warnings. Resolve conflicts before saving with **Keep & lock group → Show on plan**.

The planner calculates tubing length from circular arcs and exports those arcs to DXF. On the feed sheet, **R** gives the radius from that tangent point to the next point in the table, in the same units as X and Y. Clearance and crossing checks follow the curved path using short segments with a maximum chord deviation of 0.002 in. Verify spacing and bend allowances on site, including any corners left square and connections at the floor or manifold.

## Shortening a floor run

1. Open **Routes → Edit → Floor**. Tap **Start** for the supply end or **End** for the return end. The editor zooms to that end and highlights its pass.
2. Choose **Trim floor pass** to remove the highlighted pass and its turn. The attached lead reconnects to the new endpoint. The rest of the floor path and the manifold port stay in place. At least one floor pass must remain.
3. To shorten or extend a pass instead, drag its orange start square or blue end square along the pipe. Movement snaps in 1 inch or 10 mm steps. The round handle still slides a whole pass sideways.
4. Check the updated length, coverage and feed bends. If the new connection crosses another pipe, adjust it in **Supply** or **Return**, or choose **Undo edit**. Save with **Keep & lock group → Show on plan**.

## Reordering loops

1. In **Routes**, choose **Edit** beside a loop, including a locked one. Under **Loop port**, choose a free port to move both leads or an occupied port to swap both loops on the same manifold. Ports reserved by groups without editable routes are unavailable.
2. You can also tap the port badge to zoom in, then tap a numbered port or drag the connection to it. The floor paths stay in place. **Undo edit** reverses the whole swap.
3. Check the supply and return paths. If a crossing blocks saving, use the loop selector to adjust either loop’s feed bends, or undo the swap. Choose **Keep & lock group** (or **groups** for a swap between groups), then **Show on plan**. **Lock edits** keeps only the edited and previously locked loops fixed where possible. Unlocking a group discards its manual edits and restores automatic routing and any earlier port pins.

Loop numbers follow the assigned ports. On plans with multiple manifolds, **M2-3** means loop 3 on manifold 2. Unassigned loops use a **U** prefix. The plan, installation sheets, schedules and exports use the same numbering.

## Routing to a port

1. In **Piping**, select the manifold. Check its orientation, port count and **Port spacing** against your header. The default spacing is 2 inches (50.8 mm) center to center. Port 1 is at the left or top. The bank is centered on the manifold marker.
2. Choose **Routes → Edit** beside a loop. Tap its port badge (for example, **M1 · Port 1**) to zoom in. Use the expand icon to hide the controls while dragging. Pinch or scroll to zoom, drag empty space to pan, or select the hand tool to pan over dense tubing.
3. Tap the highlighted number on the manifold drawing or drag the center dot to it. The port turns green when both leads connect. This also works with the drawing expanded. Switch off the hand tool before editing. **Route to port** gives the same result. **Use center** returns both leads to the marker. Port routing uses a shared point in plan view for the supply and return headers. Include vertical risers and fitting allowances separately.
4. In **Supply** or **Return**, drag a point or pull on a line to add a bend. To remove the bend closest to the manifold and connect directly, drop that bend on the highlighted port. **Undo edit** restores the previous route. Check both leads, the length and any warnings. You can switch loops while resolving crossings. Use **Keep & lock group → Show on plan** to save.

Automatic connections and existing center-based locks stay at the manifold center until you choose port routing. The feed sheet lists a port connection as point **0** on each lead. A change to the manifold that moves a locked port suspends the affected group until you restore the port or unlock and edit the routes.

## Positioning a keep-out

1. In **Heating**, select the keep-out and choose **Position keep-out**. In **Piping**, use **Select** and tap the keep-out directly.
2. Choose a room or **Entire floor** as the reference. Choose **Left** or **Right** and **Top** or **Bottom**. Measure to the nearest **Edge** of the keep-out or to its **Center**. Changing sides or switching between edge and center recalculates the displayed distances without moving the shape.
3. Enter both offsets. In ft/in mode, plain numbers are inches. Try `7 5/8` or `2′ 6″`. In metric mode, plain numbers are millimeters. Both `450` and `0.45 m` give the same distance. You can also center each axis or use the nudge arrows.
4. Check the preview and choose **Apply position**. The move bypasses grid snapping and can be undone in one step. Review the routes after moving a keep-out.

Offsets exclude the extra pipe clearance. Irregular shapes and rooms use their outer bounds for measurements. The actual shape must fit inside the selected room, or inside the combined floor outline when using **Entire floor**. Selecting another room that doesn't contain the keep-out previews a move there with the same offsets. The saved position stays fixed if the reference wall moves later.

## Viewing grids

Use **Grid** beside the spacing menu in the editor or beside zoom in **Installation drawings**, **Installation mode** and the drawing preview in **Print & materials**. On phones look for the four-square icon. The editor and the viewers remember separate visibility settings in this browser. Grid lines follow the editor spacing and thin out when zoomed out. Hiding them leaves **Snap** unchanged. Printed sheets and exported files stay grid-free.

## Printing an installation set

1. Apply the routes with **Routes → Show on plan**. To include estimated flow targets, enter and save the project’s inputs in **Heat & flow**. Flow targets stay blank until a saved design has valid inputs and complete connections.
2. Open **Export → Installation drawings** or use the shortcut in **Print & materials**. The preview uses your current plan, including locked loops, port assignments and display units. Drawing colors follow loop numbers even if the editor is set to group colors. Use the numbers to identify loops on monochrome prints and larger plans where colors repeat.
3. On a phone, tap **Sheets**. Check the sheets to include, individually or by section. Tap a title to preview that sheet. **All** and **None** change the selection. The print button shows the page count. When the plan has warnings, review pages accompany every nonempty selection.
4. Choose a loop sheet and select a pass in **Locate on plan**, on the drawing or in the table. The locator shows the selected pass and measurement lines. The PDF keeps that choice. Use the magnifier to enlarge the preview.
5. Enter an optional revision label, then choose **Print / PDF** and use landscape Letter or A4. Save as PDF from your device’s print dialog. Revision, pass highlights and sheet selection apply to this print session. Keep an editable project copy for future revisions.

| Reference | Sheet contents |
| --- | --- |
| P | Dimensioned layout, numbered floor runs, supply and return leads, keep-outs and boiler lines |
| S | Loop schedule with manifold and port, tubing size and spacing, lead lengths, end allowances, total length and available flow targets |
| M | Supply and return port pairs for each manifold. Spare, reserved and disconnected ports are identified. Up to 10 pairs per sheet |
| F | Manifold center and both lead paths. X increases right from the leftmost edge of the whole slab. Y increases down from the topmost edge. Each coordinate is absolute. Start both lists at the manifold and follow the numbered points to the marked floor connection. This reverses the return path’s flow order |
| L | Individual loops, flow arrows and up to 30 straight passes per sheet. Measure to each pass midpoint from the first exterior slab edge directly to its left and above. These local wall offsets can differ from the whole-plan coordinates on F sheets |
| R | Routing, connection and saved heating design warnings to review before installation |

References stay fixed across partial exports of the same layout. For example, **L3.2** is the second page of loop 3. Footer page numbers count only the sheets being printed. Manifold bodies use the plan dimensions. Connection details are schematic. On feed sheets, start at point 0 when listed or at the manifold center otherwise. Verify physical header dimensions, port orientation, clearances, bend radii, local requirements and the heating design before cutting or installing tubing. Use the labeled dimensions instead of scaling the drawing.

## Heat & flow

1. Draw the rooms and exterior doors and windows. Open **Heat & flow** in the side panel or **Export → Heat & flow** on a phone. You can estimate room loads before creating any routes.
2. Start with **Settings**. The initial climate, construction, temperatures and pipe dimensions are examples. Enter your winter design temperature, desired indoor temperature, circuit supply and return temperatures, air changes, insulation data, slab construction and floor finish limit. Enter assembly U-values for walls, glazing, doors and ceilings, an F-factor for the slab perimeter and a resistance for the finish.
3. Open **Room loads → Loss breakdown & room inputs** for each room. Blank fields inherit project settings and geometry. A known **Design load** in Btu/h or W replaces the calculated load in all downstream estimates. Clear it to restore the calculation. The calculated breakdown stays available for comparison.
4. Compare the suggested pitch with each room’s current spacing. To apply a change, edit **Piping** and regenerate the affected routes. For groups spanning rooms, check each room’s requirement. Spacing suggestions leave the geometry, locks and assignments intact.
5. Choose **Routes → Show on plan**. Reopen **Heat & flow → Flow & pump** to see target flows per port, circuit losses, branch losses and the estimated circulator duty point. Review every warning. Unassigned demand, missing runs, invalid temperature differences and connection conflicts can block the pump schedule.
6. Enter the **combined** length of any undrawn common supply and return, the actual inside diameters, a fittings allowance and the pressure losses of equipment expressed as head at design flow. The initial equipment allowance is zero. Check the selected pump curve at the displayed flow and head. Use the flow meters to balance the loops and recheck all readings after adjustment. Balance head is the difference from the highest-loss path. Convert it to valve settings using manufacturer data.
7. **Save & close** stores inputs with the project. Reopening the tool recalculates from the current layout. **CSV** and **Print / PDF** include all three sections, including current edits. Offline access and project files work with the new inputs.

### Calculation scope

These are preliminary estimates for water in a homogeneous heated slab. Use a qualified design calculation and product data for final sizing. Check actual tubing coverage, maximum local floor temperatures, bend radii, flow meter range, circuit velocity, equipment losses, pump curves and operating conditions with zones closed. Glycol, multiple water temperatures, joist systems, detailed ground heat transfer, solar and internal gains, warm-up and controls are outside this model.

- **Room load** adds the U × area × indoor–outdoor temperature difference for opaque walls, exposed openings and ceiling, plus slab F × exposed perimeter × temperature difference and air exchange. Air loss uses room volume × ACH / 3,600 with 1.2 kg/m³ and 1,005 J/(kg·K). Shared wall sections are excluded. Keep-outs, clearances and reserved boiler paths reduce usable heating area while the full room still contributes volume and ceiling area.
- **Slab output** uses the logarithmic mean water-to-air difference divided by the estimated resistance of the pipe, slab, floor covering and surface film. For spacing s, tube radius r, center depth d and slab conductivity k in SI, the periodic line-source approximation is `s / (2πk) × ln[s / (πr) × sinh(2πd / s)]`. The tube wall adds `s × ln(OD / ID) / (2π × 0.4)`. The room-side coefficient is 10 W/(m²·K). The screen checks the widest of 12, 10, 9, 8, 6 or 4 in, or 300, 250, 200, 150 or 100 mm, meeting demand within the mean surface limit. This assumes uniform coverage over the grouped area or, before grouping, the usable floor. Verify the result against the manufacturer’s output tables and check gaps on the plan.
- **Circuit flow** splits demand by net group area in each room, then by each loop’s floor centerline length inside that room. Flow in m³/s equals watts divided by water density, 4,180 J/(kg·K) and the supply–return difference in kelvins. Leads and both end allowances contribute to friction only. A capacity shortfall flags the room while the flow calculation still uses the full design load.
- **Circulator** uses Darcy–Weisbach loss with water properties at mean temperature, 1.5 μm roughness, 64/Re for laminar flow, Swamee–Jain for turbulent flow and interpolation between Reynolds numbers 2,300 and 4,000. The fittings percentage increases equivalent length. Each boiler branch pair carries the corresponding manifold flow. The shared pipe carries total flow. With all loops open, required head is the highest combined loop and branch loss plus shared pipe and equipment head. Parallel loop heads are never added together.

## Adjusting loop boundaries

1. Open **Routes** and select **Loop boundaries** beneath a group name. This appears for connected rectangular layouts with a shared divider or a movable feed corridor. Irregular scan paths and unconnected floor runs still use **Edit**. For existing manual locks, save a revision before unlocking the group.
2. Choose a pair of loops. Drag the orange divider or use the slider and **− / +** buttons to move two passes at a time. One pass goes out and one returns. Both loop lengths include their connections and end allowances.
3. For smaller changes to serpentine runs, use **Partial row**. The neighbor picks up the portion beyond the early turn. **Balance pair** chooses a transfer to bring the two lengths closer. **Straighten** removes that transfer. Where only a single turn fits, some transfers are unavailable.
4. If there are runs on both sides and the manifold direction is automatic, select **Feed corridor** from the divider list to move the centerline. This can change several loops. For an explicitly reserved corridor, change the offset in **Piping** instead.
5. Check the highlighted runs and the new lengths. A failed check blocks **Keep boundaries**. **Reset** returns to the starting layout. **Back** discards the preview. Choose **Keep boundaries → Show on plan** to lock the group and its ports. **Edit boundaries** reopens it after saving or exporting. Unlocking returns to automatic routing. Manual path edits or releasing individual locks replace the custom divider settings.

## Routing around islands

Serpentine runs can now shorten the passes next to an interior keep-out and extend nearby turns into the space behind it. The planner tests alternate feed positions and accounts for the additional tubing when dividing the passes. Set the keep-out clearance before routing. Use **Optimize routes → Show gaps** to review the coverage and compare balance. For a corner manifold, try **Serpentine** for these detours or compare perimeter routes in the optimizer.

A corridor through a keep-out, a narrow passage or overlapping obstacles can prevent a clear route. Adjust the corridor or split the group if needed. The plan represents tubing centerlines. Verify the physical connections, minimum spacing and bends before installation.

## Projects and offline use

- Tap the plan name → **Project library**. Duplicate the current design, save a named revision or switch projects. New plans, imported files and restored revisions each open separately. The previous single-plan autosave is imported on first use.
- The planner saves edits in IndexedDB in this browser. It keeps five automatic recovery copies plus named revisions for each project. The first edit after opening a plan saves the previous state. Further edits take a recovery copy at most once every five minutes. If the latest plan fails validation, the app tries to open a readable revision as a separate copy.
- Wait for **Ready offline** in Project library before leaving the network. On iPhone or iPad, open in Safari and use **Share → Add to Home Screen**. On Android, use **Install planner** if offered or the browser's install option. Open the installed app online once and check its offline status too.
- Use **Export backup** for an independent .radiant file of the current design. Open that file to transfer between browsers, installed apps and devices. History stays local. Clearing site data or losing browser storage can erase the library. Edit a project in one tab at a time.

## Manifold feeds and individual locks

1. Under **Piping**, select a manifold → **Feed spacing & corridor**. Enter centerline spacing between feeds on that manifold. The router uses the pitch to lay out parallel lanes and checks separation outside the dashed connection circle. With integration off, zero keeps the original automatic pitch and disables the check. The circle allows the schematic feeds to converge at the marker. Verify physical connections, clearances and bends on site.
2. Leave the direction on **Automatic**, or reserve a horizontal or vertical strip through each assigned rectangular group. Set its full width and signed center offset. Positive moves down or right. The blue strip excludes floor passes. Feeds may extend outside it as needed. Some irregular rooms require Automatic or a group split.
3. Open **Routes**. Use the padlock beside a run, or **Edit → Lock edits**. Change the pattern and press **Show on plan** to save. A partial lock keeps the loop count, ports and spacing while regenerating unlocked paths. If the combination fails validation the planner warns and tries the last saved layout. If that also fails, the group is suspended. Unlock the whole group to change its port schedule.
4. In **Optimize routes**, enable **Suggest manifold positions** to test alternate locations one manifold at a time. The search skips locked connections, respects exclusions and lists movement distances. Review the diagram before **Use layout → Show on plan**. Changes stay in preview until applied.
5. **Piping → Color loops individually** cycles through six colors. Red still flags length or bend warnings. **Export → CAD** writes the current geometry to DXF with separate layers for walls, groups, keep-outs, equipment, supply, return and numbered loops. Imperial drawings use inches and metric drawings use millimeters. Show routes on the plan before exporting tubing.

## Wall setbacks

1. Open **Piping → Wall setbacks** and enter minimum distances from the drawn wall to the pipe **centerline**, in inches or millimeters. **Exterior walls** and **Interior walls** apply to floor loops. The automatic layout normally starts at half the spacing. A smaller minimum does not force a closer pass. Centered passes can sit farther away.
2. **Manifold feeds** controls supply and return independently, including the connection point. Leave it blank to allow a wall-mounted manifold. A positive minimum can require moving the marker into the floor. Boiler mains retain their separate side clearance.
3. Open **Individual walls**, pick a room, then tap an edge in the diagram or choose it from the list. Orange marks the selection and green marks other customized edges. Set a floor or feed override, or clear a value to inherit the plan setting. Zero removes that minimum. **Reset all setbacks** clears the settings and overrides. Undo restores them.
4. Only coincident sections of adjacent rooms are interior walls. Heating group boundaries do not create walls. Overrides apply to the selected edge and both sides of any shared section. The larger explicit value wins if both sides have overrides. Door and window symbols do not interrupt the rule. Split a group if a protected wall divides it, or regenerate groups with manifolds in the rooms to heat.
5. The router checks automatic routes, manual edits and saved locks. A conflicting lock stays in the file and is suspended until you restore the clearance or unlock the group. Existing plans without these settings retain their routing. Review the route comparison and drawing after changes. The gap check includes floor left clear by design.

Allow for the actual tubing radius, wall construction and fasteners when choosing minimums. Verify manufacturer and site requirements separately.

## Routing around wall keep-outs

For a rectangular group with a keep-out beside the manifold and another along the opposite wall, try **Routes → Serpentine**. The passes facing the obstruction turn back early, while the others can continue to the wall. The planner includes the clearance set on each keep-out and keeps the manifold in place. **Spiral** shortens entire strips where needed.

Review **Optimize routes → Show gaps** and check the loop lengths and available ports. The search can miss feasible layouts, especially around interior obstacles or obstructions on adjacent walls.

## Boiler supply and return

1. Place manifolds, then choose **Boiler** in the toolbar (T) or **Piping → Place boiler**. Tap the floor or its wall to position **B**. Drag B in Piping or choose **Move boiler** to reposition it. The boiler is optional. Remove it from Piping to release its reserved space.
2. Under **Piping → Boiler**, enter **Pipe centers** and **Side clearance** in inches or millimeters. Side clearance extends outward from each pipe centerline, so include pipe radius, insulation and the required separation. The starting values of 4 inches between centers and 4 inches on each side reserve a 12 inch band. Verify the actual requirements for the equipment.
3. Amber bands show the space reserved for each pair. Solid red is supply and solid blue is return. The planner tries short orthogonal paths with up to three turns inside the slab, favoring the perimeter. It routes farther manifolds first. It reports missing connections when the search cannot find a path. Try moving the equipment or reviewing the keep-outs.
4. **Routes** reserves this space for boiler lines, including when reviewing locked runs.
5. **Print & materials → Materials** and the materials CSV report the plan length of each boiler pipe separately from floor coils and loop limits. The boiler symbol and header takeoffs are schematic. Allow separately for the boiler footprint, equipment service clearances, risers, fittings, bends and pipe separation at the manifold. Use a keep-out for equipment footprints and leave the connection point clear.

## Using installation mode

1. Choose **Routes → Show on plan**, review warnings, then tap **Install** or **Export → Installation mode**. Older projects work without conversion. The guide opens at the first pending loop with a usable connection.
2. In **Coils**, check the stock length and reserve, then tap **Apply**. These settings stay fixed while installation records exist. The units used to define the coil stay with the project, even if you change display units.
3. Under **Loops**, choose a loop by manifold and port. Use **Supply**, **Floor** and **Return** to follow flow in order. Tap **Focus loop** for detail or enlarge and scroll the drawing. Tap a straight pass or use the arrows to step through the measurements.
4. Measure to the centerline midpoint between bends. The two offsets run horizontally to the first slab edge on the left and vertically to the first slab edge above, using the drawing orientation. Shared walls between adjoining rooms and keep-outs are excluded as measurement references. The straight lengths exclude curves. Verify all dimensions, pipe spacing, bends and clearances on site.
5. Check the chosen coil, enter the actual tubing used or leave it blank for the planned length, then tap **Mark installed**. The balance subtracts recorded usage only. Reserve counts toward pending allocations. If a coil is short, select another coil of the same size or **New coil** to start another full coil. Use **Undo** to correct an entry.
6. In **Pressure tests**, select the whole system or a manifold. Record the pressures, units, duration, date, tester and assessment. The planner stores your assessment. Follow the manufacturer’s procedure and applicable local requirements to determine the test conditions and result.
7. Choose **Loop sheet**, **All loops** or **Field log** and **Print / PDF** in landscape. Pass numbers link the drawing to the table. Longer loops continue after 32 passes. **Log CSV** downloads completion and pressure records.

Changes to a loop’s path, connections or tubing settings can move its records to **Previous layouts**. Earlier cuts continue to count against the coil. Remove them only when correcting the balance. Pressure records are flagged when the corresponding connections change. Hiding routes temporarily removes the current loop matches. Show the same routes again to restore them.

Records are saved locally in the current browser. Use **Export** to save a project file with your installation history before switching devices or clearing browser data. Store this file securely if it contains site or tester details.

## Comparing routes

1. Draw heating groups or choose **Auto-generate groups**. Place your manifolds, set spacing, end allowances, bend limits and port counts, then open **Routes → Optimize routes**.
2. Set **Target spread** from 5% to 30%. The default is 10%. For each manifold, spread is the difference between the longest and shortest connected loops divided by their average length across the manifold. The comparison lists the worst manifold and shows individual ranges below. Totals include supply, return and both end allowances. A target may be unattainable.
3. The search can move a full shared edge between unlocked rectangles and split automatic groups that span multiple manifolds. Turn off boundary changes to keep the current outlines. **Fill ungrouped floor** optionally tries to add groups where usable floor remains. Locked groups and manual port assignments stay in place.
4. Select **Current** or an alternative to review it. **Show gaps** highlights usable floor farther than 60% of the specified spacing from drawn tubing, including feeds. Keep-outs and their clearances are excluded. Rounded turns are approximated for this overlay. It measures geometry only. Check thermal coverage, physical pipe separation, bend limits and system hydraulics independently.
5. Choose **Use layout** to return to the route preview. You can edit or lock runs before choosing **Show on plan**. **Back** leaves the comparison without taking a suggestion. **Cancel** in the route preview discards all pending changes. Main **Undo** reverses an applied layout. Saved projects retain the chosen routing strategy, pattern, tolerance and group boundaries. **Standard routing** disables the strategy while keeping current boundaries.

**Partial rows.** In rectangular groups, **Optimize routes** can turn a longer serpentine loop back early and send its neighbor into the remaining part of the row pair. It considers both directions and both neighbors together, including the extra bends. The comparison shows how many early turns the selected layout uses. Compare the gap area as well as the length spread. Extra turns and a shifted feed corridor can change coverage. Existing projects keep their original strategy until you apply a new layout.

The search runs locally in a browser worker. It compares spiral and serpentine patterns, shifted feed corridors, alternative scan directions, and perimeter lanes for corner manifolds around obstacles. The search is bounded and can miss feasible solutions. It displays up to three different alternatives that pass connection, crossing, length and configured floor bend checks. Some may exceed the balance target. Prefer a feasible option that meets your coverage and loop requirements. Check the route warnings again after edits.

## Printing and estimating materials

1. Open **Routes** and choose **Show on plan** to apply the layout. Review any flagged groups. Before applying routes you can still print a floor plan and see a preliminary estimate based on group areas and the available connection estimates.
2. Choose **Export → Print & materials** on a phone, tablet or desktop. The same report is available in **Piping**. In **Drawing**, select **Add manifold detail sheets** to include a page for each connected manifold. The overview dimensions refer to rooms. Detail dimensions refer to heating groups. Use the dimension labels for measurements because the drawing scales to fit the page.
3. **Loop schedule** matches the numbered loops to their group, manifold, port and coil. Each connected length includes the rounded floor path, supply and return paths and the configured allowance at each end. Locked loops use their saved geometry and spacing. Incomplete runs remain visible with a dash for the total. Groups without runs appear in the review list.
4. **Materials** totals connected tubing by PEX size, counts two connection ends per loop and shows the assigned and free ports on each manifold. A connected run with a warning still counts toward the estimate. Check warnings before ordering. Verify fittings, fastening, insulation, controls, bends and hydraulic design separately.
5. Set **Coil length** and **Reserve** to match your stock. Reports start with the installation stock settings if saved, otherwise 1,000 ft or 300 m coils and 0% reserve. Report changes are temporary. Use installation mode for actual cuts and remaining balances. The planner adds reserve to each stock allocation and rounds it up to the next 0.01 ft or m. This leaves the installed length and limit check unchanged. The planner packs the longest runs first by PEX size and tries balancing across fewer coils when possible. The result may use more coils than the theoretical minimum. A run too long for one coil is flagged and left out of the coil table. The planner never splits a loop across coils.
6. Use **Print / PDF** to print **All sheets** or the **Current tab**. Choose landscape and your browser’s PDF option to save a copy. **Loop schedule** and **Materials** each have a **CSV** download. Export the project file separately to keep an editable copy.

## Editing and locking tubing

1. Open **Routes** and choose **Edit** beside a numbered loop. In **Floor**, drag a straight pass sideways. **Add jog** offsets the middle third of a pass. Select the new parallel section to move or remove the jog.
2. Select **Supply** or **Return** to drag a feed point. Pull on a feed line or use **Add point** to insert a waypoint. **Remove** deletes one. The manifold and the two floor connections stay attached. Drag empty space to pan. Use zoom, the selection arrows and the 1 inch or 10 mm movement buttons for precise changes. Use the loop selector to adjust several circuits in one group before saving. Undo and redo work across those edits.
3. Review the total length and tightest floor bend. **Keep & lock group** returns to the preview. You can also **Lock** a generated group directly. Choose **Show on plan** to save. **Back** discards the current group edits and **Cancel** discards all preview changes.
4. **Unlock** regenerates the whole group, including its manual changes, using the selected pattern. Apply with **Show on plan**. Main Undo restores the preceding project. **Hide routes** keeps the locks.

A lock stores the group's floor runs, feed paths, pattern, original spacing, manifold and ports in the project file. Other groups can regenerate around it. Floor-only locks remain unconnected until you unlock them. If a new keep-out, a boundary change or a moved or removed manifold invalidates the layout, the planner suspends the affected group. Restore the earlier conditions or unlock the group in **Routes**.

### Validation

Manual edits check the centerlines for self-intersections, crossings between runs and feeds, group boundaries, keep-outs and length limits. The group needs complete connections to lock a manifold assignment. An exterior feed or overlapping feeds may prevent locking. Enter a manufacturer-specified **Min. floor bend radius** under **Piping → PEX defaults** or the group's custom PEX settings. Zero leaves the radius check off. The editor checks the rounded floor turns only. Verify feed bends, actual pipe clearances, heating coverage and hydraulic requirements separately.

## Manifold contact

**Groups must touch their manifold** is on by default once you place a manifold. Its center must be inside the assigned group or on an edge or corner, clear of keep-outs and their clearances. Several groups can share the same point. Both leads stay within their group. Plans without manifolds can still use draft groups and floor-only previews.

- Place a manifold on the floor and choose **Auto-generate groups**. The planner can join adjacent rooms and split the floor at the manifold, including fan-shaped boundaries. It can keep larger groups with multiple loops when extra splits would leave runs disconnected or use too many ports. Review any uncovered areas in the preview.
- Existing boundaries stay in place. If a group loses contact, its connection and active port reservation are suspended. Move the marker or edit the group to restore contact. To redraw a saved layout use **Replace existing groups** after backing up any custom group settings.
- For remote connections or an exterior manifold, turn the rule off in **Piping**. You can also change it when applying a group preview. The project saves your choice.

## Generating floor routes

1. Place manifolds and set PEX spacing, length limits and per-end allowances in **Piping**. Choose **Auto-generate groups** and apply the preview, or draw your own groups. With no manifold you can still preview floor runs.
2. Select **Routes** above the bottom room bar on mobile or beside Auto-generate groups on desktop. Switch between **Spiral** and **Serpentine**. Tap a group name to zoom in. Follow the solid orange supply line from the manifold and the dashed blue return line back. The two pipes connecting a floor run to the manifold are its leads.
3. Review each numbered run, manifold, port and total against the length limit. Red runs exceed that limit or have a floor bend below the configured minimum. Split the group or change the manifold location and check again. Review any gaps, unassigned ports or disconnected runs.
4. **Show on plan** puts the routes in the Piping view and SVG export. Tap a group or manifold in Piping to highlight its runs. Switching to Heating lets you edit boundaries. The project saves the pattern and recalculates routes after edits. **Routes → Clear routes** leaves the groups and PEX settings intact.

Rectangular groups are divided into strips using the estimated loop count. Spiral interleaves inward and outward passes with both ends on the same side. Serpentine alternates parallel passes. The planner centers whole passes at the requested spacing, so edge gaps vary. Irregular groups and groups affected by keep-outs use clipped serpentine passes. The planner insets the usable area by half the spacing and leaves separate runs where it cannot join passes. Narrow sections may be missed. Check assignments for any separate runs.

### How manifold paths work

Each loop total combines the floor centerline including curved turns, both drawn lead lengths and the two extra per-end allowances. The group preview and the Routes list show combined lead length separately. Reposition a manifold or edit a keep-out to recalculate connections. Saved group boundaries stay editable and fixed until you explicitly replace them.

For a rectangular group with a manifold inside or on its boundary, the planner tries a horizontal and a vertical feed corridor. It reserves lanes for supply and return, then opens the loops toward those lanes. The space reserved for feeds narrows as pipes turn off. The layout accounts for the loop limit, coverage and differences in loop length. Existing plans recalculate automatically when opened.

For irregular areas, keep-outs and remote connections, the planner tries perimeter paths and detours around the floor runs. It checks the final feeds against the floor runs in every group, including curved turns. If a feed would cross a run, the planner omits the pair and flags the connection. Move the manifold, split the group or adjust the keep-outs and review **Routes** again. With the contact rule off, an outside manifold enters at the nearest floor boundary.

**Installation limits** — The check covers feed centerlines against floor runs. Feed paths can still overlap each other on complex or remote connections. Shared room boundaries are treated as passable. Automatic leads terminate at the manifold marker. Manual port connections use the entered spacing and orientation. Verify pipe separation, wall penetrations, bends, risers, heat output and hydraulics with the installer.

## Generating editable groups

Choose **Auto-generate groups** beside the bottom room bar on phones and tablets, or at the top of the right panel on desktop. Draw at least one room to enable it. The preview fills uncovered portions of the floor and shows net areas and estimated loop counts. Keep-outs and their clearances remain separate and reduce the net heating area. Fully excluded areas are skipped.

- **Split large areas by estimated loop length** targets one loop per group. With a manifold present, splitting starts enabled. The generator budgets both leads. With contact disabled it splits by room and can give a distant portion less floor area when the leads use more of its loop limit. Port availability, irregular boundaries and actual routing can change the final loop count. Without a manifold, estimates omit travel.
- **Replace existing groups** is off by default. Turning it on replaces unlocked groups and their custom PEX settings and port assignments. Locked groups stay in place. Rooms, keep-outs, manifolds and project defaults stay in place.
- **Apply** creates regular editable groups. Drag their edges or corners in Heating, edit names and dimensions, or change PEX settings and assignments in Piping. Later edits never trigger regeneration. Use Undo to reverse the entire generation step.

## Planning the piping

1. Use **Auto-generate groups**, select a room and choose **Create group from room**, or draw a custom group.
2. Choose **Manifold** and tap on the floor or its boundary. Repeat for additional manifolds. In **Piping**, drag a marker to move it, or select it to rename, rotate or change its port count. Each numbered port represents a supply and return pair. Adjust the drawing dimensions to match the actual manifold.
3. Set **PEX defaults** or open a group and enable **Custom PEX settings**. The initial values of ½″ PEX, 9 in spacing, a 300 ft limit and zero extra length are editable examples. Select manufacturer limits appropriate to your installation. Size is recorded for reference and does not set the hydraulic limits.
4. Open **Group assignments** to select a manifold or leave it on Auto. Expand **Loop ports** to reserve a particular port. Choosing a port also fixes that group to the current manifold. Warnings identify unavailable ports, insufficient capacity and connections beyond the loop limit.

Locked ports have first priority, followed by manual assignments. Auto processes groups in descending order of estimated floor tubing and compares combined lead lengths and allowances across reachable manifolds with enough free ports for the full group. Removing a manifold leaves its manually assigned groups unassigned. Auto groups recalculate when the layout changes.

### Reading the preliminary estimates

Before routing, floor tubing equals net group area divided by spacing in consistent units. For each candidate manifold the planner tries loop counts starting from this estimate and checks floor runs plus both paths and allowances against the loop limit. It retains an area budget for rectangular strips. The active pattern defaults to spiral. Changing the pattern can change port requirements. Unassigned groups omit travel.

## Designing a heating area

1. Use **Room** for rectangles or **Polygon** for angled and irregular rooms. Tap the corners in order. Press **Finish** or tap the starting point to close the shape. Drag a square to move one corner or a round handle to shift an edge. Width and length scale the entire outline.
2. Choose **Create group from room** in room properties, or draw a **Group** across any part of the floor. Drag to create a rectangle, or tap to trace a polygon. Groups can cross shared walls and touch one another. They cannot overlap.
3. Use **Keep-out** the same way to exclude an island, fixture or other obstacle. Set extra clearance in its properties. A dashed line shows the clearance. Overlapping exclusions count once, and only the portion of clearance inside the floor is subtracted.
4. Switch between **Floor plan** and **Heating** in the side panel to edit each layer. On phones, tap the bar at the bottom of the drawing. Heating shows available area, area assigned to groups after exclusions and the remaining unassigned area. All are geometric measurements.

Moving a room carries zones fully inside it. Resizing walls keeps zones in place, so adjust a zone first if it would extend outside the floor. Rectangular rooms support schematic openings. Polygon rooms use straight segments with up to 128 corners. A plan can contain up to 250 shapes.

## Using the editor

- Choose **Room** and drag on empty space to draw a rectangle. Select it and drag a wall or corner to resize it. Shared walls between rectangles also adjust adjoining rectangles. Drag the center to move the room. Rooms cannot overlap.
- Tap a dimension or use **Room properties**. On smaller screens, tap the bottom room bar to open the panel. In imperial mode, enter decimal feet, feet and inches such as `12' 6.5"`, or total inches such as `150"`. Metric entries are in meters.
- Scroll or pinch to zoom. Drag empty space to pan. Use **Measure** to check the distance between two points. Door and window symbols are schematic.
- Use **Export → Project file** to back up a plan before clearing site data. Open the file from the plan-name menu. SVG exports are dimensioned illustrations.
- Keyboard shortcuts include V for select, H for pan, R for room, P for polygon, G for group, K for keep-out, B for manifold, M for measure, F to fit the view, Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo.

## Development

Use Node.js 24. Run `npm ci`, then `npm run dev`. The app runs under `/radiant-planner/`. Run `npm test` for the planning and reporting tests and `npm run build` to type-check and generate the static site in `dist/`. Run `npm run preview` to inspect the build locally.

Pushes to main run the [Pages workflow](.github/workflows/pages.yml). In GitHub Pages settings choose GitHub Actions as the source. Forks with another repository name should update the base path in `vite.config.ts`.

## Planned heating workflow

1. Enter room dimensions or drag walls into place. Mark cabinets, drains and other keep-out zones.
2. Draw custom heating groups and place one or more manifolds. Assign groups manually or let the planner suggest connections.
3. Set PEX size, spacing, bend radius and maximum circuit length. Draw optional loop boundaries and supply and return corridors.
4. Generate routes, inspect each loop and lock sections before making further adjustments.
5. Review room loads, spacing and the manifold flow targets. Check the pump curve and equipment losses.
6. Export installation drawings, a loop schedule, the heating report and a material list.

## Roadmap

| Version | Planned milestone |
| --- | --- |
| 0.1 | Touch and mouse floor plan editor with grid snapping, exact dimensions, imperial and metric units, undo and redo |
| 0.2 | Irregular rooms, custom group boundaries and keep-out zones |
| 0.3 | Multiple manifolds, port assignments and tubing settings |
| 0.4 | Spiral and serpentine routes |
| 0.5 | Obstacle avoidance, manifold connections and loop balancing |
| 0.6 | Manual routing, locks and validation |
| 0.7 | Material estimates and printable drawings |
| 0.8 | Route comparison, spacing checks, group optimization and loop balancing |
| 0.9 | Installation guides, wall offsets, field sheets, coil tracking and pressure records |
| 1.0 | Project library, offline use, individual locks, adjustable feed corridors, manifold position suggestions, loop colors and DXF |
| 1.1 | Adjustable dividers, partial-row controls, pair balancing and routes behind islands |
| 1.2 | Room heat loss, suggested spacing, flow and pressure estimates, balancing and circulator duty point |
| 1.3 | Professional installation drawings — dimensioned piping layouts, color-coded loop sheets and manifold connection diagrams in one printable package |
| **1.4 · Next** | Material takeoff and cost estimation |
| 1.5 | Advanced routing optimization |
| 1.6 | Thermal visualization |
| 1.7 | Floor plan import, scale calibration and tracing for PDFs and images |

## Design priorities

Measure each continuous loop from supply to return, including both runs to the manifold. Flag impossible layouts and explain which constraints conflict. Verify heating loads, flow rates, pressure drops and manufacturer limits separately before installation.

The editor uses React, TypeScript, Vite and SVG. Clipper computes intersections and offsets at 0.0001 inch coordinate resolution. Plan data stays in your browser unless you export and share it. Keep personal floor plans out of this public repository.

## License

[MIT](LICENSE)
