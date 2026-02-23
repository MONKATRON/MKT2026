import { Component, OnInit, OnDestroy, ElementRef, ViewChild, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

@Component({
  selector: 'app-landing-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.scss',
})
export class LandingPage implements OnInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef<HTMLDivElement>;

  private scene!: THREE.Scene;
  private camera!: THREE.Camera;
  private renderer!: THREE.WebGLRenderer;
  private animationFrameId?: number;
  
  private videoElement!: HTMLVideoElement;
  private screenMeshes: Map<THREE.Mesh, HTMLVideoElement> = new Map(); // Map each screen to its video element
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private currentlyHoveredMesh: THREE.Mesh | null = null;
  
  isLoading = true;
  loadingProgress = 0;

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.initThreeJS();
    this.loadGLTFScene();
  }

  ngOnDestroy(): void {
    // Clean up
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    
    // Clean up all video elements and textures
    this.screenMeshes.forEach((videoElement, mesh) => {
      videoElement.pause();
      videoElement.src = '';
      videoElement.load();
      
      // Dispose texture
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (material.map) {
        material.map.dispose();
      }
    });
    this.screenMeshes.clear();
    
    if (this.renderer) {
      this.renderer.dispose();
    }
    
    // Clean up scene
    if (this.scene) {
      this.scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry?.dispose();
          if (Array.isArray(object.material)) {
            object.material.forEach(material => material.dispose());
          } else {
            object.material?.dispose();
          }
        }
      });
    }
    
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('mousemove', this.onMouseMove);
  }

  private initThreeJS(): void {
    // Create scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000); // You can change this color

    // Create renderer with settings optimized for emissive materials
    this.renderer = new THREE.WebGLRenderer({ 
      antialias: true,
      alpha: true 
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0; // Adjust if emissive materials are too bright/dark

    // Append renderer to container
    this.canvasContainer.nativeElement.appendChild(this.renderer.domElement);
    console.log('✓ Renderer initialized and canvas appended');

    // Default lights removed - using lights from GLTF scene
    // Uncomment below if you need fallback lighting:
    // const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    // this.scene.add(ambientLight);
    // const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    // directionalLight.position.set(5, 5, 5);
    // this.scene.add(directionalLight);

    // Handle window resize
    window.addEventListener('resize', this.onWindowResize.bind(this));
    
    // Add mouse move listener for raycast hover detection
    window.addEventListener('mousemove', this.onMouseMove.bind(this), false);
  }

  private loadGLTFScene(): void {
    const loader = new GLTFLoader();

    // Setup DRACOLoader for compressed geometry
    const dracoLoader = new DRACOLoader();
    // Use CDN for Draco decoder (or host locally in /public/draco/)
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    dracoLoader.setDecoderConfig({ type: 'js' }); // Use 'wasm' for better performance
    loader.setDRACOLoader(dracoLoader);

    // Setup KTX2Loader for compressed textures (optional, uncomment if needed)
    // const ktx2Loader = new KTX2Loader();
    // ktx2Loader.setTranscoderPath('https://unpkg.com/three@0.168.0/examples/jsm/libs/basis/');
    // ktx2Loader.detectSupport(this.renderer);
    // loader.setKTX2Loader(ktx2Loader);

    // Updated path for Angular 17+ public folder
    const gltfPath = '/models/MKT2026.glb';

    console.log('Loading compressed GLTF with Draco support...');

    loader.load(
      gltfPath,
      // onLoad callback
      (gltf) => {
        console.log('GLTF loaded, analyzing structure...');
        
        // Log what's in the GLTF
        console.log('gltf.cameras:', gltf.cameras);
        console.log('gltf.scene:', gltf.scene);
        
        // Add the scene
        this.scene.add(gltf.scene);

        // Calculate bounding box for reference
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        // Extract camera from GLTF - comprehensive search
        let cameraFound = false;
        const foundCameras: THREE.Camera[] = [];

        // Method 1: Check gltf.cameras array
        if (gltf.cameras && gltf.cameras.length > 0) {
          console.log('✓ Found cameras in gltf.cameras array:', gltf.cameras.length);
          gltf.cameras.forEach((cam, index) => {
            console.log(`  Camera ${index}:`, cam.name, cam.type);
          });
          foundCameras.push(...gltf.cameras);
        } 
        
        // Method 2: Search entire scene hierarchy
        console.log('Searching scene hierarchy for cameras...');
        gltf.scene.traverse((child) => {
          if (child instanceof THREE.Camera) {
            console.log('✓ Found camera in hierarchy:', child.name, 'Type:', child.type);
            foundCameras.push(child);
          } else if (child.type === 'PerspectiveCamera' || child.type === 'OrthographicCamera') {
            console.log('✓ Found camera object:', child.name, 'Type:', child.type);
            foundCameras.push(child as THREE.Camera);
          }
        });

        // Use the first camera found
        if (foundCameras.length > 0) {
          this.camera = foundCameras[0];
          console.log(`✅ Using camera: "${this.camera.name}" (${foundCameras.length} total found)`);
          cameraFound = true;
          
          // Add camera to scene if it's not already there
          if (!this.camera.parent) {
            this.scene.add(this.camera);
            console.log('Added camera to scene');
          }
        }

        // Method 3: Fallback - create default camera
        if (!cameraFound) {
          console.warn('⚠ No camera found in GLTF, creating default camera');
          
          const maxDim = Math.max(size.x, size.y, size.z);
          const fov = 50;
          const cameraDistance = maxDim / (2 * Math.tan((fov * Math.PI) / 360));
          
          this.camera = new THREE.PerspectiveCamera(
            fov,
            window.innerWidth / window.innerHeight,
            0.1,
            cameraDistance * 10
          );
          
          this.camera.position.set(
            center.x + cameraDistance,
            center.y + cameraDistance * 0.5,
            center.z + cameraDistance
          );
          this.camera.lookAt(center);
          this.scene.add(this.camera);
        }

        // Update aspect ratio for the camera
        if (this.camera instanceof THREE.PerspectiveCamera) {
          this.camera.aspect = window.innerWidth / window.innerHeight;
          this.camera.updateProjectionMatrix();
        }

        console.log('Scene loaded successfully:', {
          sceneCenter: center,
          sceneSize: size,
          cameraName: this.camera.name || 'Default',
          cameraPosition: this.camera.position,
          cameraRotation: this.camera.rotation
        });

        // Setup video material for Screen1
        this.setupVideoMaterial();

        // Start animation
        this.animate();

        // Hide preloader with change detection
        console.log('✅ Hiding preloader and showing scene...');
        setTimeout(() => {
          this.isLoading = false;
          this.cdr.detectChanges();
          console.log('Preloader hidden, scene should be visible');
        }, 500);
      },
      // onProgress callback
      (xhr) => {
        if (xhr.lengthComputable) {
          this.loadingProgress = (xhr.loaded / xhr.total) * 100;
          this.cdr.detectChanges(); // Trigger Angular change detection
          console.log(`Loading: ${this.loadingProgress.toFixed(2)}%`);
        }
      },
      // onError callback
      (error) => {
        console.error('❌ Error loading GLTF:', error);
        this.isLoading = false;
        this.cdr.detectChanges();
      }
    );
  }

  private animate = (): void => {
    this.animationFrameId = requestAnimationFrame(this.animate);
    
    // Update raycaster for hover detection
    this.checkHover();
    
    // Update all video textures that are playing
    this.screenMeshes.forEach((videoElement, mesh) => {
      if (!videoElement.paused) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (material.map) {
          material.map.needsUpdate = true;
        }
      }
    });
    
    this.renderer.render(this.scene, this.camera);
  };

  private setupVideoMaterial(): void {
    console.log('Setting up individual video files for each screen...');
    console.log('Available meshes:', this.getMeshNames());

    // Map screen names to video files - using actual Blender names (monitor1_scrn, etc.)
    const screenVideoMap: { [key: string]: string } = {
      'monitor1_scrn': 'Scr1.mp4',
      'monitor2_scrn': 'Scr2.mp4',
      'monitor3_scrn': 'Scr3.mp4',
      'monitor4_scrn': 'Scr4.mp4',
      'monitor5_scrn': 'Scr5.mp4',
      'monitor6_scrn': 'Scr6.mp4'
    };

    let screenCount = 0;
    
    this.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const meshName = child.name.toLowerCase();
        let videoFile: string | null = null;
        let materialIndexToReplace: number | undefined;

        console.log('Checking mesh:', child.name);

        // Check if this mesh matches any of our screen names
        for (const [screenName, videoFileName] of Object.entries(screenVideoMap)) {
          if (meshName.includes(screenName.toLowerCase()) || meshName === screenName.toLowerCase()) {
            videoFile = videoFileName;
            console.log(`✓ MATCHED ${child.name} → ${videoFile}`);
            break;
          }
        }

        // Also check by material name containing "screen"
        if (!videoFile && child.material) {
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach((mat, index) => {
            console.log('  Material name:', mat.name);
            if (mat.name.toLowerCase().includes('screen')) {
              // Try to extract number from material name (e.g., "Screen1" → 1)
              const match = mat.name.match(/(\d+)/);
              if (match) {
                const screenNum = parseInt(match[1]);
                videoFile = `Scr${screenNum}.mp4`;
                materialIndexToReplace = index;
                console.log(`✓ MATCHED by material: ${child.name} (${mat.name}) → ${videoFile}`);
              }
            }
          });
        }

        // Apply video material if we found a match
        if (videoFile) {
          this.applyIndividualVideo(child, videoFile, materialIndexToReplace);
          screenCount++;
        }
      }
    });

    if (screenCount === 0) {
      console.error('❌ NO SCREENS MATCHED! Check mesh/material names.');
    } else {
      console.log(`✅ Setup ${screenCount} screens with individual videos`);
    }
  }

  private applyIndividualVideo(mesh: THREE.Mesh, videoFileName: string, materialIndex?: number): void {
    // Create video element for this specific screen
    const videoElement = document.createElement('video');
    videoElement.src = `/screen_materials/${videoFileName}`;
    videoElement.crossOrigin = 'anonymous';
    videoElement.loop = true;
    videoElement.muted = true;
    videoElement.playsInline = true;
    videoElement.preload = 'auto';
    
    videoElement.addEventListener('error', () => {
      console.error(`❌ Error loading ${videoFileName}:`, videoElement.error?.message);
    });

    videoElement.addEventListener('loadeddata', () => {
      console.log(`✓ Loaded ${videoFileName} for ${mesh.name}`);
    });

    // Create texture
    const videoTexture = new THREE.VideoTexture(videoElement);
    videoTexture.minFilter = THREE.LinearFilter;
    videoTexture.magFilter = THREE.LinearFilter;
    videoTexture.colorSpace = THREE.SRGBColorSpace;
    videoTexture.flipY = false; // GLTF textures use flipY = false
    
    // Scale to UV bounds
    const uvBounds = this.getUVBounds(mesh);
    if (uvBounds) {
      const uvWidth = uvBounds.maxU - uvBounds.minU;
      const uvHeight = uvBounds.maxV - uvBounds.minV;
      
      const scaleX = 1 / uvWidth;
      const scaleY = 1 / uvHeight;
      
      videoTexture.repeat.set(scaleX, scaleY);
      videoTexture.offset.set(-uvBounds.minU * scaleX, -uvBounds.minV * scaleY);
    }
    
    // Create material
    const videoMaterial = new THREE.MeshStandardMaterial({
      map: videoTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: videoTexture,
      emissiveIntensity: 2.0,
      toneMapped: false,
      side: THREE.DoubleSide
    });

    // Apply material
    if (materialIndex !== undefined && Array.isArray(mesh.material)) {
      mesh.material[materialIndex] = videoMaterial;
    } else {
      mesh.material = videoMaterial;
    }

    // Store mesh -> video element mapping
    this.screenMeshes.set(mesh, videoElement);
    
    this.debugUVCoordinates(mesh);
  }

  private getUVBounds(mesh: THREE.Mesh): { minU: number, maxU: number, minV: number, maxV: number } | null {
    const geometry = mesh.geometry;
    const uvAttribute = geometry.getAttribute('uv');
    
    if (!uvAttribute) {
      return null;
    }

    let minU = Infinity, maxU = -Infinity;
    let minV = Infinity, maxV = -Infinity;

    for (let i = 0; i < uvAttribute.count; i++) {
      const u = uvAttribute.getX(i);
      const v = uvAttribute.getY(i);
      
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }

    return { minU, maxU, minV, maxV };
  }

  private debugUVCoordinates(mesh: THREE.Mesh): void {
    const geometry = mesh.geometry;
    const uvAttribute = geometry.getAttribute('uv');
    
    if (!uvAttribute) {
      console.warn('⚠ No UV coordinates found on mesh');
      return;
    }

    let minU = Infinity, maxU = -Infinity;
    let minV = Infinity, maxV = -Infinity;

    for (let i = 0; i < uvAttribute.count; i++) {
      const u = uvAttribute.getX(i);
      const v = uvAttribute.getY(i);
      
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }

    console.log('📐 UV coordinates for mesh:', mesh.name);
    console.log('  U range:', minU.toFixed(3), 'to', maxU.toFixed(3), '(width:', (maxU - minU).toFixed(3), ')');
    console.log('  V range:', minV.toFixed(3), 'to', maxV.toFixed(3), '(height:', (maxV - minV).toFixed(3), ')');
    console.log('  This mesh uses the region from:');
    console.log('    Bottom-Left:', `(${minU.toFixed(3)}, ${minV.toFixed(3)})`);
    console.log('    Top-Right:', `(${maxU.toFixed(3)}, ${maxV.toFixed(3)})`);
  }

  private getMeshNames(): string[] {
    const names: string[] = [];
    this.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        names.push(child.name || 'unnamed');
      }
    });
    return names;
  }

  private onMouseMove(event: MouseEvent): void {
    // Calculate mouse position in normalized device coordinates (-1 to +1)
    this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
  }

  private checkHover(): void {
    if (this.screenMeshes.size === 0 || !this.camera) return;

    // Update raycaster with camera and mouse position
    this.raycaster.setFromCamera(this.mouse, this.camera);

    // Check for intersections with any screen mesh
    const screenArray = Array.from(this.screenMeshes.keys());
    const intersects = this.raycaster.intersectObjects(screenArray, false);

    if (intersects.length > 0) {
      const hoveredMesh = intersects[0].object as THREE.Mesh;
      
      // If this is a new mesh being hovered
      if (this.currentlyHoveredMesh !== hoveredMesh) {
        // Pause the previously hovered mesh's video
        if (this.currentlyHoveredMesh) {
          const prevVideo = this.screenMeshes.get(this.currentlyHoveredMesh);
          if (prevVideo && !prevVideo.paused) {
            prevVideo.pause();
            console.log('⏸ Paused:', this.currentlyHoveredMesh.name);
          }
        }
        
        // Play the newly hovered mesh's video
        this.currentlyHoveredMesh = hoveredMesh;
        const currentVideo = this.screenMeshes.get(hoveredMesh);
        if (currentVideo && currentVideo.paused) {
          currentVideo.play().catch((error) => {
            console.error('❌ Error playing video:', error);
          });
          console.log('▶ Playing:', hoveredMesh.name);
        }
      }
    } else {
      // No mesh being hovered - pause current if any
      if (this.currentlyHoveredMesh) {
        const video = this.screenMeshes.get(this.currentlyHoveredMesh);
        if (video && !video.paused) {
          video.pause();
          console.log('⏸ Paused:', this.currentlyHoveredMesh.name);
        }
        this.currentlyHoveredMesh = null;
      }
    }
  }

  // Public method to access camera for programmatic control
  public getCamera(): THREE.Camera | null {
    return this.camera || null;
  }

  // Public method to access scene for adding/removing objects
  public getScene(): THREE.Scene | null {
    return this.scene || null;
  }

  // Example: Animate camera to a position
  public animateCameraTo(position: THREE.Vector3, duration: number = 2000): void {
    if (!this.camera) return;
    
    // Simple animation example - you can use GSAP or other animation libraries
    const startPos = this.camera.position.clone();
    const startTime = Date.now();
    
    const animateStep = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Ease in-out
      const eased = progress < 0.5 
        ? 2 * progress * progress 
        : -1 + (4 - 2 * progress) * progress;
      
      this.camera.position.lerpVectors(startPos, position, eased);
      
      if (progress < 1) {
        requestAnimationFrame(animateStep);
      }
    };
    
    animateStep();
  }

  private onWindowResize = (): void => {
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
    }

    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}