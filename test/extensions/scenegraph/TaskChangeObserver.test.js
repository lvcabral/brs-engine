const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { Task, Node, sgRoot, serializeTaskM, initializeTask, getComponentDefinitionMap, setupInterpreterWithSubEnvs } =
    scenegraph;
const { BrsDevice, BrsString, Interpreter, RoAssociativeArray, RoMessagePort, SharedObject } = core;

const COMPONENTS = {
    "WorkerTask.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="WorkerTask" extends="Task">
    <interface>
        <field id="status" type="string" value="" />
    </interface>
</component>`,
};

describe("Task change field observer and multi-port restoration", () => {
    let interpreter;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.mkdirSync("pkg:/components");
        for (const [name, text] of Object.entries(COMPONENTS)) {
            BrsDevice.fileSystem.writeFileSync(`pkg:/components/${name}`, text);
        }
    });

    beforeEach(() => {
        sgRoot.setCurrentThread(0);
        interpreter = new Interpreter();
        const definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        sgRoot.setCurrentThread(0);
        sgRoot.setNodeDefMap(new Map());
    });

    test("appendChild on a running Task fans out the change field to wake up the task port", () => {
        const task = new Task([], "WorkerTask");
        task.threadId = 2;
        task.active = true;
        task.started = true;
        task.inThread = false;

        // Register a remote port observer on "change" (simulating a running Task waiting on m.port).
        task.resolveField("change").addRemotePortObserver(2, task.runNumber);

        const fanout = new SharedObject();
        task.fanoutBuffer = fanout;
        const reader = new SharedObject();
        reader.setBuffer(fanout.getBuffer());

        vi.spyOn(sgRoot, "threadTasks", "get").mockReturnValue([task]);

        const child = new Node([], "ContentNode");
        task.appendChildToParent(child);
        task.flushFanout();

        expect(reader.getVersion()).toBe(1);
        const update = reader.load(true);
        expect(update.action).toBe("set");
        expect(update.key).toBe("change");
        expect(update.value).toEqual({ Index1: 0, Index2: 0, Operation: "add" });
    });

    test("restores each observer onto its exact m-scope port in a multi-port Task", () => {
        const renderTask = new Task([], "WorkerTask");
        renderTask.addNodeField("status", "string", false);
        const otherPort = new RoMessagePort();
        const changePort = new RoMessagePort();

        const m = new RoAssociativeArray([]);
        m.set(new BrsString("top"), renderTask, true);
        m.set(new BrsString("global"), sgRoot.mGlobal, true);
        // Put otherPort BEFORE port in m so fallback-to-first-port would pick the wrong port.
        m.set(new BrsString("otherPort"), otherPort, true);
        m.set(new BrsString("port"), changePort, true);
        renderTask.m = m;

        interpreter.environment.hostNode = renderTask;
        renderTask.addObserver(interpreter, "unscoped", new BrsString("status"), otherPort);
        renderTask.addObserver(interpreter, "unscoped", new BrsString("change"), changePort);

        const serializedM = JSON.parse(JSON.stringify(serializeTaskM(m, renderTask)));
        const observed = serializedM.top["_observed_"];
        expect(observed).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ name: "status", port: "otherPort" }),
                expect.objectContaining({ name: "change", port: "port" }),
            ])
        );

        // Restore on the simulated task thread.
        const taskData = {
            id: 3,
            name: "WorkerTask",
            m: serializedM,
            render: { id: "0", type: "Render" },
        };
        const restoredTask = initializeTask(interpreter, taskData);
        const restoredOtherPort = restoredTask.m.get(new BrsString("otherPort"));
        const restoredChangePort = restoredTask.m.get(new BrsString("port"));

        expect(restoredOtherPort).toBeInstanceOf(RoMessagePort);
        expect(restoredChangePort).toBeInstanceOf(RoMessagePort);
        expect(restoredOtherPort).not.toBe(restoredChangePort);

        // Deliver a fanned-out "change" update on the task thread and verify m.port wakes up.
        const fanout = new SharedObject();
        restoredTask.setTaskBuffer(fanout.getBuffer());
        fanout.store({
            id: 0,
            action: "set",
            type: "task",
            address: restoredTask.getAddress(),
            key: "change",
            value: { Index1: 0, Index2: 0, Operation: "add" },
        });
        restoredTask.processThreadUpdate();

        const changeEvents = restoredChangePort.drainMessages(() => true);
        const otherEventsAfterChange = restoredOtherPort.drainMessages(() => true);
        expect(changeEvents).toHaveLength(1);
        expect(changeEvents[0].fieldName.getValue()).toBe("change");
        expect(otherEventsAfterChange).toHaveLength(0);

        // Deliver a "status" update and verify m.otherPort receives it (not m.port).
        fanout.store({
            id: 0,
            action: "set",
            type: "task",
            address: restoredTask.getAddress(),
            key: "status",
            value: "done",
        });
        restoredTask.processThreadUpdate();

        const statusEvents = restoredOtherPort.drainMessages(() => true);
        expect(statusEvents).toHaveLength(1);
        expect(statusEvents[0].fieldName.getValue()).toBe("status");
        expect(restoredChangePort.drainMessages(() => true)).toHaveLength(0);
    });
});
