/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { GraphicsBitmap, GraphicsData, MaxTextureMemory } from "../common";

/**
 * Global texture-memory registry, modeling Roku's internal `roGraphics` object.
 *
 * This module keeps a set of every live bitmap currently loaded into "texture memory"
 * so it can be reported via the ECP `query/r2d2-bitmaps` endpoint (and, later, telnet).
 * It is intentionally dependency-light: bitmaps are tracked through the `GraphicsTexture`
 * descriptor `RoBitmap` registers and fonts are pulled lazily through a provider hook set
 * by the font registry, so neither this module nor `BrsDevice` needs to import the concrete
 * `RoBitmap`/`RoFontRegistry` classes.
 */

/** Describes a bitmap held in texture memory. It must not reference the bitmap (see `textures`). */
export interface GraphicsTexture {
    readonly address: string;
    readonly name: string;
    readonly width: number;
    readonly height: number;
    alpha: boolean;
}

/**
 * Descriptors of the bitmaps currently loaded into texture memory. They don't keep the bitmaps
 * alive. A `WeakRef` would: its target is kept until the current job ends, and an app runs as a single job.
 */
const textures = new Set<GraphicsTexture>();

// Removes the bitmaps collected without being disposed. It runs only when the thread yields to its event loop.
const collectedTextures = new FinalizationRegistry<GraphicsTexture>((texture) => textures.delete(texture));

// Incrementing counter used to generate synthetic pointer-like addresses.
let addressCounter = 0x1e100000;

// Optional provider returning the registered fonts as graphics bitmaps.
let fontProvider: (() => GraphicsBitmap[]) | undefined;

/** Generates the next synthetic pointer-like address (hex string). */
export function nextAddress(): string {
    addressCounter += 0x70;
    return `0x${addressCounter.toString(16)}`;
}

/**
 * Adds a bitmap to the texture-memory registry.
 * @param bitmap the bitmap, only used to find out when it's garbage collected
 * @param texture its descriptor
 */
export function registerTexture(bitmap: object, texture: GraphicsTexture): void {
    textures.add(texture);
    collectedTextures.register(bitmap, texture, texture);
}

/** Removes a bitmap from the texture-memory registry, given its descriptor. */
export function unregisterTexture(texture: GraphicsTexture): void {
    textures.delete(texture);
    collectedTextures.unregister(texture);
}

/** Clears the texture-memory registry (used on app shutdown/reset). */
export function clearTextures(): void {
    textures.clear();
}

/** Registers a provider that returns the currently registered fonts as bitmaps. */
export function setFontTextureProvider(provider: () => GraphicsBitmap[]): void {
    fontProvider = provider;
}

/** Builds a `GraphicsBitmap` entry from a live texture. */
function toBitmap(texture: GraphicsTexture): GraphicsBitmap {
    const { address, name, width, height, alpha } = texture;
    const bpp = alpha ? 4 : 3;
    return {
        address,
        width,
        height,
        bpp,
        size: width * height * bpp, // Approximate: Roku pads to texture alignment
        name,
    };
}

/**
 * Collects the current texture-memory state as a `GraphicsData` object.
 * @param channelId the running app id (or "dev" for sideloaded apps)
 * @param max the maximum texture memory in bytes
 */
export function collectGraphicsData(channelId: string, max: number = MaxTextureMemory): GraphicsData {
    const bitmaps: GraphicsBitmap[] = [];
    for (const texture of textures) {
        if (texture.width > 0 && texture.height > 0) {
            bitmaps.push(toBitmap(texture));
        }
    }
    if (fontProvider) {
        bitmaps.push(...fontProvider());
    }
    let used = 0;
    for (const bitmap of bitmaps) {
        used += bitmap.size;
    }
    return {
        timestamp: Date.now(),
        channelId: channelId || "dev",
        systemMemory: { used: 0 },
        textureMemory: { used, available: Math.max(0, max - used), max },
        bitmaps,
    };
}
