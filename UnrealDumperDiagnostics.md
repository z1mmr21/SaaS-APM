# Unreal Engine Property Dumper - Диагностика и исправления

## Проблема

Вы получали неправильные типы свойств:
- `TArray<Unknown>` вместо `bool`
- `None` вместо `float`
- `Voice` вместо `uint8`
- `OptionalProperty` вместо `ObjectPtr <ClassName>`
- Пустые типы для delegates
- `read_error_struct1` вместо структур

## Возможные причины

### 1. ClassPrivate может быть зашифрован

В некоторых версиях UE указатель на `FFieldClass` (ClassPrivate) может быть зашифрован. Если вы используете `DecryptClass()` для UObject, возможно, нужно использовать аналогичную дешифрацию для FField.

**Проверка:**
```cpp
uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
printf("ClassPrivate: 0x%llX\n", class_private);
```

Если адрес выглядит странно (слишком маленький, например `0x100000001`), попробуйте:
```cpp
uint64_t class_private = DecryptFieldClass(ffield_addr);
// или используйте аналогичный алгоритм дешифрации
```

### 2. Неправильный offset для ClassPrivate

Убедитесь, что `OFFSET_FFIELD_CLASS_PRIVATE = 0x48` правильный для вашей версии UE.

**Как проверить:**
1. Найдите известное свойство (например, float в классе Actor)
2. Используйте `DumpMemoryView` для этого свойства
3. Найдите offset, где находится указатель на FFieldClass с именем "FloatProperty"

### 3. Проблема с FName resolution

Если `GetObjectShortName` возвращает неправильные имена, проверьте вашу функцию `resolve_name`.

**Тест:**
```cpp
// В GetPropertyTypeName добавьте:
printf("[DEBUG] FField: 0x%llX, ClassPrivate: 0x%llX, ClassName: %s\n",
       ffield_addr, class_private, class_name.c_str());
```

### 4. ArrayProperty Inner offset может быть неправильным

Для ArrayProperty Inner обычно находится по offset 0x70, но это может различаться в разных версиях UE.

**Диагностика ArrayProperty:**
```cpp
if (class_name == "ArrayProperty")
{
    DumpMemoryView(ffield_addr, controlRegister, 0x300);

    // Попробуйте разные offset:
    uint64_t inner_70 = ReadU64(ffield_addr + 0x70);
    uint64_t inner_78 = ReadU64(ffield_addr + 0x78);
    uint64_t inner_80 = ReadU64(ffield_addr + 0x80);

    printf("Possible Inner pointers:\n");
    printf("  +0x70: 0x%llX\n", inner_70);
    printf("  +0x78: 0x%llX\n", inner_78);
    printf("  +0x80: 0x%llX\n", inner_80);
}
```

## Исправления в UnrealDumperFix.cpp

### 1. Добавлена поддержка ByteProperty с Enum
```cpp
if (class_name == "ByteProperty") {
    uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_BYTEPROPERTY_ENUM);
    if (enum_addr) {
        std::string enum_name = GetObjectShortName(enum_addr, cfg);
        return "uint8 " + enum_name;
    }
    return "uint8";
}
```

### 2. Улучшена обработка EnumProperty
```cpp
if (class_name == "EnumProperty") {
    uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_ENUMPROPERTY_ENUM);
    uint64_t underlying_prop = ReadU64(ffield_addr + OFFSET_ENUMPROPERTY_UNDERLYING);

    std::string enum_name = "Invalid";
    if (enum_addr) {
        enum_name = GetObjectShortName(enum_addr, cfg);
    }
    return "Enum " + enum_name;
}
```

### 3. Добавлена поддержка ObjectPtrProperty
```cpp
if (class_name == "ObjectPtrProperty") {
    uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
    if (prop_class) {
        std::string class_type = GetObjectShortName(prop_class, cfg);
        return "ObjectPtr " + class_type;
    }
    return "OptionalProperty";
}
```

### 4. Добавлена поддержка MulticastSparseDelegate
```cpp
if (class_name == "MulticastDelegateProperty" ||
    class_name == "MulticastInlineDelegateProperty" ||
    class_name == "MulticastSparseDelegateProperty")
{
    uint64_t signature = ReadU64(ffield_addr + OFFSET_DELEGATEPROPERTY_SIGNATURE);
    if (signature) {
        std::string sig_name = GetObjectShortName(signature, cfg);
        return "MulticastSparseDelegate " + sig_name;
    }
    return "MulticastDelegate";
}
```

### 5. Улучшена диагностика ArrayProperty
```cpp
if (class_name == "ArrayProperty") {
    uint64_t inner = ReadU64(ffield_addr + OFFSET_ARRAYPROPERTY_INNER);

    printf("[DEBUG] ArrayProperty at 0x%llX, Inner at +0x70: 0x%llX\n",
           ffield_addr, inner);

    // Проверка валидности указателя
    if (inner && inner > 0x10000 && inner < 0x800000000000) {
        std::string inner_type = GetPropertyTypeName(inner, cfg);
        return "TArray<" + inner_type + ">";
    } else {
        printf("[!] Invalid Inner pointer, dumping memory:\n");
        DumpMemoryView(ffield_addr, controlRegister, 0x100);
        return "TArray<Unknown>";
    }
}
```

## Пошаговая отладка

### Шаг 1: Проверьте один проблемный property

Добавьте в `CollectClassProperties`:
```cpp
if (p.name == "bUseControllerRotationPitch") {
    DiagnoseProperty(f, cfg);
}
```

### Шаг 2: Проверьте ClassPrivate

Если `ClassName` неправильный, проблема в чтении ClassPrivate. Варианты:
- Неправильный offset (не 0x48)
- Требуется дешифрация
- FName resolution работает неправильно

### Шаг 3: Проверьте структуру FField

Сравните вашу структуру с официальной:
```cpp
struct FField {
    void* ClassPrivate;       // +0x00 (возможно +0x48 если наследуется от чего-то)
    FField* Owner;            // +0x08
    FField* Next;             // +0x10 (или +0x58)
    FName NamePrivate;        // +0x18 (или +0x50)
    EObjectFlags FlagsPrivate; // +0x20
};

struct FProperty : public FField {
    int32 ArrayDim;           // +0x30
    int32 ElementSize;        // +0x34
    // ...
    int32 Offset_Internal;    // +0x4C (или +0x84)
    // ...
};
```

Если ваши offset не совпадают, структура может быть другой в вашей версии UE.

## Альтернативное решение

Если ClassPrivate зашифрован, можно использовать альтернативный подход:
1. Найти таблицу FFieldClass (аналог vtable)
2. Получить список всех FFieldClass с их именами
3. Сравнивать указатель ClassPrivate с известными адресами

```cpp
static std::unordered_map<uint64_t, std::string> g_field_class_cache;

static void InitFieldClassCache(const DumperConfig& cfg) {
    // Найти все FFieldClass в памяти и закэшировать
    // Например, через сканирование или известные адреса
}

static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);

    // Попробуйте найти в кэше
    if (g_field_class_cache.count(class_private)) {
        std::string class_name = g_field_class_cache[class_private];
        // ... остальная логика
    }
}
```

## Тестирование

После применения исправлений проверьте вывод для класса `Pawn`:
- `bUseControllerRotationPitch` должен быть `bool`, а не `TArray<Unknown>`
- `BaseEyeHeight` должен быть `float`, а не `None`
- `AutoPossessPlayer` должен быть `uint8 EAutoReceiveInput`
- `PlayerState` должен быть `ObjectPtr PlayerState`
- `ControlInputVector` должен быть `Struct Vector`

## Дополнительные ресурсы

Если проблема продолжается:
1. Проверьте версию Unreal Engine (UE4 vs UE5 имеют разные структуры)
2. Используйте IDA/Ghidra для анализа бинарника и поиска правильных offset
3. Сравните с официальным исходным кодом UE (если доступен)
4. Проверьте, использует ли игра дополнительную обфускацию структур
