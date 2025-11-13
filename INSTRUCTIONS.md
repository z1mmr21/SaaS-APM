# Инструкция по исправлению Unreal Engine Dumper

## Главная проблема

**FFieldClass - это НЕ UObject!** У него другая структура памяти.

- UObject имеет FName по offset **0x50** (OFFSET_NAME_PRIVATE)
- FFieldClass имеет FName по offset **0x00**

Когда вы используете `GetObjectShortName(cls_addr, cfg)` для чтения имени FFieldClass, вы читаете с неправильного offset и получаете мусор.

## Что нужно сделать

### 1. Добавьте новую функцию GetFieldClassName

```cpp
// FFieldClass - это НЕ UObject! У него другая структура
// FFieldClass::Name находится по offset 0x00, а не 0x50
static std::string GetFieldClassName(uint64_t field_class_addr, const DumperConfig& cfg)
{
	if (!field_class_addr) return "Unknown";

	// FFieldClass имеет FName по offset 0x00 (не 0x50 как UObject!)
	return FNameToString(field_class_addr, cfg, field_class_addr + 0x00);
}
```

### 2. Замените вашу функцию GetPropertyTypeName

Ваша текущая версия:
```cpp
static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
	const uint64_t cls_addr = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
	if (!cls_addr) return "Unknown";

	std::string cls_name = GetObjectShortName(cls_addr, cfg); // ❌ НЕПРАВИЛЬНО!
	// ...
}
```

Правильная версия:
```cpp
static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
	const uint64_t cls_addr = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
	if (!cls_addr) return "Unknown";

	std::string cls_name = GetFieldClassName(cls_addr, cfg); // ✅ ПРАВИЛЬНО!
	// ...
}
```

### 3. Добавьте обработку всех типов свойств

Используйте полную версию из файла `UnrealDumperFixed.cpp`. Она включает:

- ✅ Все примитивные типы (bool, int32, float, double, FName, FString, etc.)
- ✅ ByteProperty с enum
- ✅ EnumProperty (возвращает имя enum)
- ✅ StructProperty (возвращает имя структуры без префикса "struct")
- ✅ ObjectProperty → `ClassName*`
- ✅ ObjectPtrProperty → `ClassName*`
- ✅ ClassProperty → `TSubclassOf<ClassName>`
- ✅ WeakObjectProperty → `TWeakObjectPtr<ClassName>`
- ✅ SoftObjectProperty → `TSoftObjectPtr<ClassName>`
- ✅ DelegateProperty → `FScriptDelegate`
- ✅ MulticastDelegateProperty → `FMulticastScriptDelegate`
- ✅ ArrayProperty → `TArray<InnerType>`
- ✅ MapProperty → `TMap<KeyType, ValueType>`
- ✅ SetProperty → `TSet<ElementType>`
- ✅ InterfaceProperty → `TScriptInterface<InterfaceName>`

## Что изменится в выводе

### До (неправильно):
```cpp
struct MovementParameterModifications {
public:
    void* GroundFriction; // 0x0 (4)        // ❌ должно быть float
    void* BrakingDeceleration; // 0x4 (4)   // ❌ должно быть float
    struct ModifiedInputVec; // 0x10 (24)   // ❌ должно быть Vector
};

struct PendulumExecutionContext {
public:
    struct Pawn; // 0x40 (8)                // ❌ должно быть Pawn*
    ArrayProperty IsServer; // 0x50 (1)     // ❌ должно быть bool
};
```

### После (правильно):
```cpp
struct MovementParameterModifications {
public:
    float GroundFriction; // 0x0 (4)
    float BrakingDeceleration; // 0x4 (4)
    Vector ModifiedInputVec; // 0x10 (24)
};

struct PendulumExecutionContext {
public:
    Pawn* Pawn; // 0x40 (8)
    bool IsServer; // 0x50 (1)
};
```

## Диагностика проблем

Если после исправления всё ещё видите неправильные типы, используйте функцию `DiagnoseProperty`:

```cpp
static void CollectClassProperties(uint64_t class_addr, const DumperConfig& cfg,
	std::vector<UnrealDump::PropertyInfo>& out)
{
	uint64_t f = ReadU64(class_addr + OFFSET_CHILD_PROPERTIES);
	while (f)
	{
		UnrealDump::PropertyInfo p;
		p.name = FNameToString(class_addr, cfg, f + OFFSET_PROPRETY_FNAME);

		// Добавьте диагностику для проблемных свойств:
		if (p.name == "GroundFriction" || p.name == "IsServer")
		{
			DiagnoseProperty(f, cfg);
		}

		p.type_name = GetPropertyTypeName(f, cfg);
		p.offset = ReadU32(f + OFFSET_PROPERTY_OFFSET);
		p.size = ReadU32(f + OFFSET_PROPERTY_SIZE);
		out.push_back(p);
		f = ReadU64(f + OFFSET_NEXT_FFIELD);
	}
}
```

Это выведет подробную информацию о структуре свойства и покажет, правильно ли читается ClassPrivate.

## Проверка что FName resolution работает

Если вы всё ещё видите мусорные имена (кириллицу, странные символы), проблема в вашей функции `resolve_name`:

```cpp
std::function<std::string(uint32_t, uint32_t)> resolve_name;
```

Убедитесь, что:
1. FNamePool правильно найден в памяти
2. Дешифрация FName работает корректно
3. Индексы FName валидные

Для теста выведите несколько известных имен:
```cpp
// Тестируем известные классы
uint64_t actor_class = /* адрес класса Actor */;
std::string name = GetObjectShortName(actor_class, cfg);
printf("Actor class name: %s\n", name.c_str()); // Должно быть "Actor"
```

## Итоговый чеклист

- [ ] Добавлена функция `GetFieldClassName`
- [ ] В `GetPropertyTypeName` заменено `GetObjectShortName` на `GetFieldClassName`
- [ ] Добавлена обработка всех типов свойств
- [ ] Для ObjectProperty/ObjectPtrProperty читается PropertyClass и возвращается `ClassName*`
- [ ] Для ArrayProperty читается Inner и возвращается `TArray<InnerType>`
- [ ] Для StructProperty возвращается имя структуры без префикса "struct"
- [ ] Убраны хардкоды типа `if (cls_name == "Voice") return "uint8";`
- [ ] Проверено, что `resolve_name` работает корректно

## Если проблемы остаются

1. **Мусорные имена типов** → проблема в `resolve_name` или FNamePool
2. **Все типы "Unknown"** → ClassPrivate может быть зашифрован (попробуйте дешифрацию)
3. **ArrayProperty Inner = NULL** → проверьте offset 0x70, возможно нужен другой offset
4. **struct вместо имени** → GetObjectShortName возвращает неправильные имена для UScriptStruct

Используйте `DiagnoseProperty` для отладки конкретных проблемных свойств.
