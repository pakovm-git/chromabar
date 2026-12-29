import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

const FadeBlurEffect = GObject.registerClass(class ChromabarFadeBlurMaskEffect extends Clutter.Effect {
    vfunc_set_actor(actor) {
        this._target = null;
        this._failed = false;
        this._captures = 0;
        super.vfunc_set_actor(actor);
    }

    _createTarget(context, width, height) {
        const buffers = Array.from({length: 2}, () => {
            const texture = Cogl.Texture2D.new_with_size(context, width, height);
            texture.set_components(Cogl.TextureComponents.RGBA);
            texture.allocate();
            const framebuffer = Cogl.Offscreen.new_with_texture(texture);
            framebuffer.allocate();
            framebuffer.orthographic(0, 0, width, height, -1, 1);
            const pipeline = Cogl.Pipeline.new(context);
            pipeline.set_layer_texture(0, texture);
            pipeline.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
            return {framebuffer, pipeline};
        });
        // Mask the blur's output, after its backdrop has been captured and blurred.
        buffers[1].pipeline.add_snippet(Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, null,
            'cogl_color_out *= 1.0 - smoothstep(0.0, 1.0, cogl_tex_coord_in[0].y);'));
        return {context, width, height, buffers};
    }

    vfunc_paint_node(node, paintContext) {
        const actor = this.get_actor();
        if (this._failed || actor.width <= 0 || actor.height <= 0) return;
        const source = paintContext.get_framebuffer();
        const matrix = source.get_modelview_matrix().multiply(source.get_projection_matrix()).to_float();
        const corners = [[0, 0], [actor.width, actor.height]].map(([x, y]) => {
            const w = x * matrix[3] + y * matrix[7] + matrix[15];
            return [
                source.get_viewport_x() + ((x * matrix[0] + y * matrix[4] + matrix[12]) / w + 1) * source.get_viewport_width() / 2,
                source.get_viewport_y() + (1 - (x * matrix[1] + y * matrix[5] + matrix[13]) / w) * source.get_viewport_height() / 2,
            ];
        });
        if (!corners.flat().every(Number.isFinite)) return;
        const x = Math.floor(Math.min(corners[0][0], corners[1][0]) + 0.001);
        const y = Math.floor(Math.min(corners[0][1], corners[1][1]) + 0.001);
        const width = Math.ceil(Math.max(corners[0][0], corners[1][0]) - 0.001) - x;
        const height = Math.ceil(Math.max(corners[0][1], corners[1][1]) - 0.001) - y;
        const sourceX = Math.max(0, x);
        const sourceY = Math.max(0, y);
        const copyWidth = Math.min(x + width, source.get_width()) - sourceX;
        const copyHeight = Math.min(y + height, source.get_height()) - sourceY;
        if (width <= 0 || height <= 0 || copyWidth <= 0 || copyHeight <= 0) return;

        try {
            const context = source.get_context();
            if (this._target?.context !== context || this._target.width !== width || this._target.height !== height)
                this._target = this._createTarget(context, width, height);
            const [background, output] = this._target.buffers;
            const clip = paintContext.get_redraw_clip();
            const [stageX, stageY] = actor.get_transformed_position();
            const [stageWidth, stageHeight] = actor.get_transformed_size();
            const coverage = clip?.contains_rectangle(new Mtk.Rectangle({
                x: Math.floor(stageX), y: Math.floor(stageY),
                width: Math.ceil(stageX + stageWidth) - Math.floor(stageX),
                height: Math.ceil(stageY + stageHeight) - Math.floor(stageY),
            })) ?? Mtk.RegionOverlap.IN;
            if (coverage !== Mtk.RegionOverlap.IN) {
                // Unrepainted framebuffer pixels can already contain our previous blur.
                if (coverage === Mtk.RegionOverlap.PART || !this._target.valid) actor.queue_redraw();
                if (this._target.valid) {
                    const cached = Clutter.PipelineNode.new(output.pipeline);
                    cached.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: actor.width, y2: actor.height}));
                    node.add_child(cached);
                }
                return;
            }
            background.framebuffer.clear4f(Cogl.BufferBit.COLOR, 0, 0, 0, 0);
            output.framebuffer.clear4f(Cogl.BufferBit.COLOR, 0, 0, 0, 0);
            const masked = Clutter.LayerNode.new_to_framebuffer(output.framebuffer, output.pipeline);
            masked.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: actor.width, y2: actor.height}));
            const blurred = Clutter.BlurNode.new(width, height, 8);
            blurred.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: width, y2: height}));
            const captured = Clutter.LayerNode.new_to_framebuffer(background.framebuffer, background.pipeline);
            captured.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: width, y2: height}));
            const blit = Clutter.BlitNode.new(source);
            blit.add_blit_rectangle(sourceX, sourceY, sourceX - x, sourceY - y, copyWidth, copyHeight);
            captured.add_child(blit);
            blurred.add_child(captured);
            masked.add_child(blurred);
            node.add_child(masked);
            this._target.valid = true;
            this._captures++;
        } catch (error) {
            this._failed = true;
            this._target = null;
            console.error('Chromabar Fade Blur Test rendering failed:', error);
        }
    }
});

export function createBlurActor() {
    const actor = new St.Widget({name: 'chromabar-blur-fade-test-blur', reactive: false});
    actor.add_effect(new FadeBlurEffect());
    return actor;
}
