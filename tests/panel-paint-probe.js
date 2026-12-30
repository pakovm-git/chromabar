import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

// Copy the actual panel backdrop during paint without repainting or changing it.
const ProbeEffect = GObject.registerClass(class ChromabarPanelProbeEffect extends Clutter.Effect {
    vfunc_paint_node(node, context) {
        const source = context.get_framebuffer();
        if (!this.texture) {
            this.texture = Cogl.Texture2D.new_with_size(source.get_context(), 1, 1);
            this.texture.allocate();
            this.framebuffer = Cogl.Offscreen.new_with_texture(this.texture);
            this.framebuffer.allocate();
            this.framebuffer.orthographic(0, 0, 1, 1, -1, 1);
            this.pipeline = Cogl.Pipeline.new(source.get_context());
            this.pipeline.set_layer_texture(0, this.texture);
            this.pipeline.set_color(new Cogl.Color({red: 0, green: 0, blue: 0, alpha: 0}));
        }
        const [x, y] = this.get_actor().get_transformed_position();
        const layer = Clutter.LayerNode.new_to_framebuffer(this.framebuffer, this.pipeline);
        layer.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: 1, y2: 1}));
        const copy = Clutter.BlitNode.new(source);
        copy.add_blit_rectangle(Math.floor(x), Math.floor(y), 0, 0, 1, 1);
        layer.add_child(copy);
        node.add_child(layer);
        this.paints = (this.paints ?? 0) + 1;
    }
});

const DelayedPaintEffect = GObject.registerClass(class ChromabarDelayedStripPaint extends Clutter.Effect {
    vfunc_paint_node() {
        this.enabled = false;
        this.get_actor().queue_redraw();
    }
});

export function delayFirstStripPaint(strip) {
    strip.add_effect(new DelayedPaintEffect());
}

export function createPanelProbe(Main, extension) {
    const group = new Clutter.Actor({width: 0, height: 0, reactive: false});
    const actor = new Clutter.Actor({width: 1, height: 1,
        x: Main.panel.x + Main.panel.width / 4, y: Main.panel.y + Main.panel.height * 0.9,
        reactive: false});
    const effect = new ProbeEffect();
    actor.add_effect(effect);
    group.add_child(actor);
    Main.panel.get_parent().insert_child_above(group, extension._backgroundGroup);
    return {actor: group, effect, async sample() {
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const image = await Shell.Screenshot.composite_to_stream(effect.texture,
                0, 0, 1, 1, 1, null, 0, 0, 1, stream);
            const pixels = image.get_pixels();
            return {r: pixels[0], g: pixels[1], b: pixels[2]};
        } finally {
            stream.close(null);
        }
    }};
}
